import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import QRCode from 'qrcode';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { db, CATEGORIES, VAULT_FILES_DIR, BACKUPS_DIR, E2EE_SHARES_DIR } from './db.mjs';
import {
  hashPassword,
  verifyPassword,
  encryptBuffer,
  decryptBuffer,
  createSignedToken,
  verifySignedToken,
  generateTotpSecret,
  verifyTotpCode,
  buildOtpAuthUri,
  generateRecoveryCodes,
  hashSha256,
} from './crypto.mjs';
import {
  createUserBackup,
  readBackupZipBuffer,
  restoreFromBackup,
  startAutoBackupScheduler,
} from './backupService.mjs';
import { ensureDemoUser, seedStarterDocumentsForUser } from './seedDemo.mjs';
import { createSessionAndToken, recordLoginActivity } from './securityService.mjs';
import {
  extractTextFromBuffer,
  suggestCategoryAndTags,
  analyzeDocumentIntelligence,
  answerVaultQuestion,
} from './aiAssistant.mjs';

const PORT = Number(process.env.PORT || 4100);
const app = express();

app.use(express.json({ limit: '6mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

function sanitizeUser(user) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.full_name,
    totpEnabled: Boolean(user.totp_enabled),
    autoBackupEnabled: Boolean(user.auto_backup_enabled),
    autoBackupIntervalHours: user.auto_backup_interval_hours,
    lastBackupAt: user.last_backup_at,
    sessionTimeoutMinutes: user.session_timeout_minutes ?? 15,
    createdAt: user.created_at,
  };
}

function computeExpiryState(expiryDate, reminderDays = 30) {
  if (!expiryDate) return { status: 'no_expiry', daysRemaining: null };
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const exp = new Date(`${expiryDate}T00:00:00`);
  const diffDays = Math.ceil((exp.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return { status: 'expired', daysRemaining: diffDays };
  if (diffDays <= reminderDays) return { status: 'expiring_soon', daysRemaining: diffDays };
  return { status: 'valid', daysRemaining: diffDays };
}

function serializeDocument(doc, includeText = false) {
  const expiry = computeExpiryState(doc.expiry_date, doc.reminder_days);
  const out = {
    id: doc.id,
    title: doc.title,
    originalFilename: doc.original_filename,
    mimeType: doc.mime_type,
    fileSize: doc.file_size,
    category: doc.category,
    tags: JSON.parse(doc.tags_json || '[]'),
    expiryDate: doc.expiry_date,
    reminderDays: doc.reminder_days,
    expiryStatus: expiry.status,
    daysRemaining: expiry.daysRemaining,
    notes: doc.notes,
    sha256: doc.sha256,
    isStarred: Boolean(doc.is_starred),
    createdAt: doc.created_at,
    updatedAt: doc.updated_at,
  };
  if (includeText) {
    out.extractedText = doc.extracted_text || '';
  }
  return out;
}

function getClientMeta(req) {
  const ip =
    (req.headers['x-forwarded-for'] && String(req.headers['x-forwarded-for']).split(',')[0].trim()) ||
    req.socket?.remoteAddress ||
    '127.0.0.1';
  const userAgent = String(req.headers['user-agent'] || 'Unknown Client').slice(0, 180);
  return { ip, userAgent };
}

function getWebAuthnRpInfo(req) {
  const originHeader = req.headers.origin;
  const hostHeader = req.get('host') || `localhost:${PORT}`;
  const rpID = req.hostname || hostHeader.split(':')[0] || 'localhost';
  const expectedOrigin = originHeader || `${req.protocol}://${hostHeader}`;
  return { rpID, expectedOrigin, rpName: 'SafeVault Zero-Trust Vault' };
}

function recordHistory({ documentId, userId, actorLabel, action, req }) {
  const { ip, userAgent } = getClientMeta(req);
  db.prepare(
    `INSERT INTO download_history (id, document_id, user_id, actor_label, action, ip_address, user_agent, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    documentId,
    userId,
    actorLabel,
    action,
    ip,
    userAgent,
    new Date().toISOString()
  );
}

function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const queryToken = typeof req.query.token === 'string' ? req.query.token : null;
  const token = bearerToken || queryToken;

  const payload = verifySignedToken(token);
  if (!payload || payload.scope !== 'session') {
    return res.status(401).json({ error: 'Authentication required or session expired' });
  }

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
  if (!user || user.session_version !== payload.sv) {
    return res.status(401).json({ error: 'Session invalidated. Please sign in again.' });
  }

  if (payload.sid) {
    const session = db
      .prepare('SELECT * FROM sessions WHERE id = ? AND user_id = ?')
      .get(payload.sid, user.id);
    if (!session || session.is_revoked) {
      return res.status(401).json({ error: 'This device session was revoked. Please sign in again.' });
    }
    if (session.expires_at && Date.now() > Date.parse(session.expires_at)) {
      db.prepare('UPDATE sessions SET is_revoked = 1 WHERE id = ?').run(session.id);
      return res.status(401).json({ error: 'Session timed out due to inactivity. Please unlock again.' });
    }
    const timeoutMinutes = user.session_timeout_minutes ?? 15;
    const ttlMs = timeoutMinutes > 0 ? Math.max(timeoutMinutes * 60 * 1000, 300_000) : 7 * 86400_000;
    const now = Date.now();
    db.prepare('UPDATE sessions SET last_active_at = ?, expires_at = ? WHERE id = ?').run(
      new Date(now).toISOString(),
      new Date(now + ttlMs).toISOString(),
      session.id
    );
    req.sessionId = session.id;
  }

  req.user = user;
  next();
}

function backfillExtractedTextForUser(userId) {
  const rows = db
    .prepare("SELECT * FROM documents WHERE user_id = ? AND (extracted_text IS NULL OR extracted_text = '')")
    .all(userId);
  for (const doc of rows) {
    const filePath = path.join(VAULT_FILES_DIR, doc.storage_key);
    if (!fs.existsSync(filePath)) continue;
    try {
      const plain = decryptBuffer(fs.readFileSync(filePath), doc.iv, doc.auth_tag);
      const text = extractTextFromBuffer(plain, doc.mime_type, doc.original_filename);
      if (text) {
        db.prepare('UPDATE documents SET extracted_text = ? WHERE id = ?').run(text, doc.id);
      }
    } catch {
      // ignore unreadable files
    }
  }
}

// Health & Metadata
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'SafeVault API', timestamp: new Date().toISOString() });
});

app.get('/api/categories', (req, res) => {
  res.json({ categories: CATEGORIES });
});

// Auth Routes
app.post('/api/auth/register', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const fullName = String(req.body.fullName || '').trim();
    const password = String(req.body.password || '');
    const seedStarter = Boolean(req.body.seedStarter);

    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (fullName.length < 2) {
      return res.status(400).json({ error: 'Full name must be at least 2 characters.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const userId = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO users (id, email, full_name, password_hash, totp_enabled, auto_backup_enabled, auto_backup_interval_hours, session_timeout_minutes, created_at)
       VALUES (?, ?, ?, ?, 0, 1, 24, 15, ?)`
    ).run(userId, email, fullName, hashPassword(password), now);

    if (seedStarter) {
      await seedStarterDocumentsForUser(userId, fullName);
    }

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    const { token } = createSessionAndToken({ user, authMethod: 'password', req });
    recordLoginActivity({ user, email: user.email, eventType: 'login_success', req });
    res.status(201).json({ token, user: sanitizeUser(user) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create vault account.' });
  }
});

app.post('/api/auth/login', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !verifyPassword(password, user.password_hash)) {
    recordLoginActivity({ user, email, eventType: 'login_failed', req });
    return res.status(401).json({ error: 'Invalid email or master password.' });
  }

  if (user.totp_enabled) {
    const challengeToken = createSignedToken(
      { sub: user.id, sv: user.session_version, scope: '2fa_challenge' },
      300
    );
    return res.json({
      requires2fa: true,
      challengeToken,
      email: user.email,
    });
  }

  const { token } = createSessionAndToken({ user, authMethod: 'password', req });
  const activity = recordLoginActivity({ user, email: user.email, eventType: 'login_success', req });
  res.json({
    token,
    user: sanitizeUser(user),
    requires2fa: false,
    suspiciousAlert: activity.isSuspicious ? activity.suspiciousReason : null,
  });
});

app.post('/api/auth/verify-2fa', (req, res) => {
  const { challengeToken, code } = req.body || {};
  const payload = verifySignedToken(challengeToken);
  if (!payload || payload.scope !== '2fa_challenge') {
    return res.status(401).json({ error: '2FA challenge expired. Please sign in again.' });
  }

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
  if (!user || !user.totp_enabled || user.session_version !== payload.sv) {
    return res.status(401).json({ error: 'Invalid 2FA session.' });
  }

  const cleanCode = String(code || '').trim().toUpperCase();
  let verified = verifyTotpCode(user.totp_secret, cleanCode);

  if (!verified) {
    const hashedCodes = JSON.parse(user.backup_codes_json || '[]');
    const candidateHash = hashSha256(cleanCode);
    const idx = hashedCodes.indexOf(candidateHash);
    if (idx !== -1) {
      verified = true;
      hashedCodes.splice(idx, 1);
      db.prepare('UPDATE users SET backup_codes_json = ? WHERE id = ?').run(
        JSON.stringify(hashedCodes),
        user.id
      );
    }
  }

  if (!verified) {
    recordLoginActivity({ user, email: user.email, eventType: '2fa_failed', req });
    return res.status(401).json({ error: 'Invalid 6-digit authenticator code or recovery code.' });
  }

  const { token } = createSessionAndToken({ user, authMethod: '2fa_totp', req });
  const activity = recordLoginActivity({ user, email: user.email, eventType: '2fa_success', req });
  res.json({
    token,
    user: sanitizeUser(user),
    suspiciousAlert: activity.isSuspicious ? activity.suspiciousReason : null,
  });
});

app.post('/api/auth/demo-login', async (req, res) => {
  try {
    const user = await ensureDemoUser();
    backfillExtractedTextForUser(user.id);
    const { token } = createSessionAndToken({ user, authMethod: 'demo_vault', req });
    recordLoginActivity({ user, email: user.email, eventType: 'login_success', req });
    res.json({ token, user: sanitizeUser(user) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Unable to initialize demo vault.' });
  }
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  backfillExtractedTextForUser(req.user.id);
  const hashedCodes = JSON.parse(req.user.backup_codes_json || '[]');
  const unackedAlerts = db
    .prepare(
      'SELECT COUNT(*) AS count FROM login_activity WHERE user_id = ? AND is_suspicious = 1 AND acknowledged = 0'
    )
    .get(req.user.id).count;

  res.json({
    user: sanitizeUser(req.user),
    remainingRecoveryCodes: hashedCodes.length,
    unacknowledgedAlerts: unackedAlerts,
    currentSessionId: req.sessionId || null,
  });
});

app.post('/api/auth/logout', requireAuth, (req, res) => {
  if (req.sessionId) {
    db.prepare('UPDATE sessions SET is_revoked = 1 WHERE id = ? AND user_id = ?').run(
      req.sessionId,
      req.user.id
    );
  }
  res.json({ ok: true });
});

app.post('/api/auth/logout-all', requireAuth, (req, res) => {
  db.prepare('UPDATE users SET session_version = session_version + 1 WHERE id = ?').run(req.user.id);
  db.prepare('UPDATE sessions SET is_revoked = 1 WHERE user_id = ?').run(req.user.id);
  res.json({ ok: true });
});

// Biometric WebAuthn Passkeys (Fingerprint / Face ID / Windows Hello)
app.post('/api/auth/webauthn/register/options', requireAuth, async (req, res) => {
  try {
    const { rpID, rpName } = getWebAuthnRpInfo(req);
    const existingCreds = db
      .prepare('SELECT credential_id, transports_json FROM webauthn_credentials WHERE user_id = ?')
      .all(req.user.id);

    const options = await generateRegistrationOptions({
      rpName,
      rpID,
      userName: req.user.email,
      userDisplayName: req.user.full_name,
      userID: new TextEncoder().encode(req.user.id),
      attestationType: 'none',
      excludeCredentials: existingCreds.map((c) => ({
        id: c.credential_id,
        transports: JSON.parse(c.transports_json || '[]'),
      })),
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'required',
      },
    });

    const challengeId = crypto.randomUUID();
    const now = new Date();
    db.prepare(
      `INSERT INTO webauthn_challenges (id, user_id, email, challenge, type, expires_at, created_at)
       VALUES (?, ?, ?, ?, 'registration', ?, ?)`
    ).run(
      challengeId,
      req.user.id,
      req.user.email,
      options.challenge,
      new Date(now.getTime() + 5 * 60 * 1000).toISOString(),
      now.toISOString()
    );

    res.json({ options, challengeId });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to prepare biometric passkey registration.' });
  }
});

app.post('/api/auth/webauthn/register/verify', requireAuth, async (req, res) => {
  try {
    const { challengeId, response, deviceLabel } = req.body || {};
    const challengeRow = db
      .prepare("SELECT * FROM webauthn_challenges WHERE id = ? AND user_id = ? AND type = 'registration'")
      .get(challengeId, req.user.id);

    if (!challengeRow || Date.now() > Date.parse(challengeRow.expires_at)) {
      return res.status(400).json({ error: 'Biometric registration challenge expired.' });
    }

    const { rpID, expectedOrigin } = getWebAuthnRpInfo(req);
    const verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: challengeRow.challenge,
      expectedOrigin,
      expectedRPID: rpID,
      requireUserVerification: true,
    });

    if (!verification.verified || !verification.registrationInfo) {
      return res.status(400).json({ error: 'Biometric verification failed.' });
    }

    const { credential } = verification.registrationInfo;
    const pubKeyBase64Url = Buffer.from(credential.publicKey).toString('base64url');
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO webauthn_credentials (id, user_id, credential_id, public_key, counter, device_label, transports_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      req.user.id,
      credential.id,
      pubKeyBase64Url,
      credential.counter || 0,
      String(deviceLabel || 'Biometric Passkey (Fingerprint / Face ID)').slice(0, 60),
      JSON.stringify(credential.transports || []),
      now
    );

    db.prepare('DELETE FROM webauthn_challenges WHERE id = ?').run(challengeId);
    res.json({ ok: true, id, credentialId: credential.id });
  } catch (err) {
    console.error(err);
    res.status(400).json({ error: err.message || 'Biometric passkey verification failed.' });
  }
});

app.delete('/api/auth/webauthn/credentials/:id', requireAuth, (req, res) => {
  db.prepare('DELETE FROM webauthn_credentials WHERE id = ? AND user_id = ?').run(
    req.params.id,
    req.user.id
  );
  res.json({ ok: true });
});

app.post('/api/auth/webauthn/login/options', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user) {
      return res.status(404).json({ error: 'No vault account found for this email.' });
    }
    const creds = db
      .prepare('SELECT * FROM webauthn_credentials WHERE user_id = ?')
      .all(user.id);
    if (creds.length === 0) {
      return res
        .status(400)
        .json({ error: 'No biometric passkey enrolled yet. Sign in and enroll one in Security Center.' });
    }

    const { rpID } = getWebAuthnRpInfo(req);
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: 'required',
      allowCredentials: creds.map((c) => ({
        id: c.credential_id,
        transports: JSON.parse(c.transports_json || '[]'),
      })),
    });

    const challengeId = crypto.randomUUID();
    const now = new Date();
    db.prepare(
      `INSERT INTO webauthn_challenges (id, user_id, email, challenge, type, expires_at, created_at)
       VALUES (?, ?, ?, ?, 'authentication', ?, ?)`
    ).run(
      challengeId,
      user.id,
      user.email,
      options.challenge,
      new Date(now.getTime() + 5 * 60 * 1000).toISOString(),
      now.toISOString()
    );

    res.json({ options, challengeId });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Unable to start biometric login.' });
  }
});

app.post('/api/auth/webauthn/login/verify', async (req, res) => {
  try {
    const { challengeId, response } = req.body || {};
    const challengeRow = db
      .prepare("SELECT * FROM webauthn_challenges WHERE id = ? AND type = 'authentication'")
      .get(challengeId);
    if (!challengeRow || Date.now() > Date.parse(challengeRow.expires_at)) {
      return res.status(400).json({ error: 'Biometric login challenge expired.' });
    }

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(challengeRow.user_id);
    const credRow = db
      .prepare('SELECT * FROM webauthn_credentials WHERE credential_id = ? AND user_id = ?')
      .get(response?.id, challengeRow.user_id);

    if (!user || !credRow) {
      return res.status(401).json({ error: 'Biometric credential not recognized.' });
    }

    const { rpID, expectedOrigin } = getWebAuthnRpInfo(req);
    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challengeRow.challenge,
      expectedOrigin,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: {
        id: credRow.credential_id,
        publicKey: new Uint8Array(Buffer.from(credRow.public_key, 'base64url')),
        counter: credRow.counter,
        transports: JSON.parse(credRow.transports_json || '[]'),
      },
    });

    if (!verification.verified) {
      recordLoginActivity({ user, email: user.email, eventType: 'login_failed', req });
      return res.status(401).json({ error: 'Biometric verification rejected.' });
    }

    const nowIso = new Date().toISOString();
    db.prepare('UPDATE webauthn_credentials SET counter = ?, last_used_at = ? WHERE id = ?').run(
      verification.authenticationInfo.newCounter,
      nowIso,
      credRow.id
    );
    db.prepare('DELETE FROM webauthn_challenges WHERE id = ?').run(challengeId);

    const { token } = createSessionAndToken({ user, authMethod: 'biometric', req });
    const activity = recordLoginActivity({ user, email: user.email, eventType: 'biometric_login', req });

    res.json({
      token,
      user: sanitizeUser(user),
      suspiciousAlert: activity.isSuspicious ? activity.suspiciousReason : null,
    });
  } catch (err) {
    console.error(err);
    res.status(401).json({ error: err.message || 'Biometric login failed.' });
  }
});

// Security Center: Sessions, Login Activity, Suspicious Alerts, Session Timeout
app.get('/api/security/overview', requireAuth, (req, res) => {
  const sessions = db
    .prepare(
      'SELECT * FROM sessions WHERE user_id = ? AND is_revoked = 0 ORDER BY last_active_at DESC'
    )
    .all(req.user.id)
    .map((s) => ({
      id: s.id,
      deviceName: s.device_name,
      browser: s.browser,
      os: s.os,
      ipAddress: s.ip_address,
      authMethod: s.auth_method,
      createdAt: s.created_at,
      lastActiveAt: s.last_active_at,
      expiresAt: s.expires_at,
      isCurrent: s.id === req.sessionId,
    }));

  const loginActivity = db
    .prepare('SELECT * FROM login_activity WHERE user_id = ? ORDER BY created_at DESC LIMIT 60')
    .all(req.user.id)
    .map((l) => ({
      id: l.id,
      eventType: l.event_type,
      deviceName: l.device_name,
      browser: l.browser,
      os: l.os,
      ipAddress: l.ip_address,
      isSuspicious: Boolean(l.is_suspicious),
      suspiciousReason: l.suspicious_reason,
      acknowledged: Boolean(l.acknowledged),
      createdAt: l.created_at,
    }));

  const webauthnCredentials = db
    .prepare('SELECT id, device_label, created_at, last_used_at FROM webauthn_credentials WHERE user_id = ?')
    .all(req.user.id)
    .map((c) => ({
      id: c.id,
      deviceLabel: c.device_label,
      createdAt: c.created_at,
      lastUsedAt: c.last_used_at,
    }));

  res.json({
    sessionTimeoutMinutes: req.user.session_timeout_minutes ?? 15,
    sessions,
    loginActivity,
    webauthnCredentials,
    unacknowledgedAlerts: loginActivity.filter((a) => a.isSuspicious && !a.acknowledged),
  });
});

app.patch('/api/security/settings', requireAuth, (req, res) => {
  const allowed = [0, 5, 15, 30, 60];
  const requested = Number(req.body.sessionTimeoutMinutes);
  const timeout = allowed.includes(requested) ? requested : 15;
  db.prepare('UPDATE users SET session_timeout_minutes = ? WHERE id = ?').run(timeout, req.user.id);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json({ user: sanitizeUser(updated) });
});

app.delete('/api/security/sessions/:id', requireAuth, (req, res) => {
  db.prepare('UPDATE sessions SET is_revoked = 1 WHERE id = ? AND user_id = ?').run(
    req.params.id,
    req.user.id
  );
  res.json({ ok: true, revokedCurrent: req.params.id === req.sessionId });
});

app.post('/api/security/sessions/revoke-others', requireAuth, (req, res) => {
  if (req.sessionId) {
    db.prepare('UPDATE sessions SET is_revoked = 1 WHERE user_id = ? AND id != ?').run(
      req.user.id,
      req.sessionId
    );
  } else {
    db.prepare('UPDATE sessions SET is_revoked = 1 WHERE user_id = ?').run(req.user.id);
  }
  res.json({ ok: true });
});

app.post('/api/security/alerts/:id/acknowledge', requireAuth, (req, res) => {
  db.prepare('UPDATE login_activity SET acknowledged = 1 WHERE id = ? AND user_id = ?').run(
    req.params.id,
    req.user.id
  );
  res.json({ ok: true });
});

app.post('/api/security/alerts/acknowledge-all', requireAuth, (req, res) => {
  db.prepare('UPDATE login_activity SET acknowledged = 1 WHERE user_id = ? AND is_suspicious = 1').run(
    req.user.id
  );
  res.json({ ok: true });
});

// 2FA management
app.post('/api/auth/2fa/setup', requireAuth, async (req, res) => {
  try {
    const secret = generateTotpSecret();
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret, req.user.id);
    const otpauthUri = buildOtpAuthUri({ secret, email: req.user.email });
    const qrDataUrl = await QRCode.toDataURL(otpauthUri, {
      width: 220,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    });
    res.json({ secret, otpauthUri, qrDataUrl });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to generate 2FA setup QR code.' });
  }
});

app.post('/api/auth/2fa/enable', requireAuth, (req, res) => {
  const code = String(req.body.code || '').trim();
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!user.totp_secret) {
    return res.status(400).json({ error: 'Initialize 2FA setup before verifying.' });
  }
  if (!verifyTotpCode(user.totp_secret, code)) {
    return res.status(400).json({ error: 'Verification code did not match. Ensure device clock is synced.' });
  }

  const { plainCodes, hashedCodes } = generateRecoveryCodes(8);
  db.prepare('UPDATE users SET totp_enabled = 1, backup_codes_json = ? WHERE id = ?').run(
    JSON.stringify(hashedCodes),
    user.id
  );
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  res.json({ user: sanitizeUser(updated), recoveryCodes: plainCodes });
});

app.post('/api/auth/2fa/disable', requireAuth, (req, res) => {
  const { password, code } = req.body || {};
  if (!verifyPassword(String(password || ''), req.user.password_hash)) {
    return res.status(401).json({ error: 'Incorrect master password.' });
  }
  if (req.user.totp_enabled && !verifyTotpCode(req.user.totp_secret, String(code || ''))) {
    return res.status(401).json({ error: 'Invalid 6-digit authenticator code.' });
  }

  db.prepare(
    "UPDATE users SET totp_enabled = 0, totp_secret = NULL, backup_codes_json = '[]' WHERE id = ?"
  ).run(req.user.id);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json({ user: sanitizeUser(updated) });
});

// Documents CRUD + Encrypted Upload & Streaming
app.get('/api/documents', requireAuth, (req, res) => {
  const { category, search, expiryStatus, starred } = req.query;
  const rows = db
    .prepare('SELECT * FROM documents WHERE user_id = ? ORDER BY updated_at DESC')
    .all(req.user.id);

  let docs = rows.map((r) => serializeDocument(r));

  if (category && category !== 'All') {
    docs = docs.filter((d) => d.category === category);
  }
  if (starred === 'true') {
    docs = docs.filter((d) => d.isStarred);
  }
  if (expiryStatus && expiryStatus !== 'all') {
    docs = docs.filter((d) => d.expiryStatus === expiryStatus);
  }
  if (search && String(search).trim()) {
    const q = String(search).trim().toLowerCase();
    docs = docs.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.originalFilename.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q) ||
        d.notes.toLowerCase().includes(q) ||
        d.tags.some((t) => t.toLowerCase().includes(q))
    );
  }

  const allSerialized = rows.map((r) => serializeDocument(r));
  const summary = {
    totalDocs: allSerialized.length,
    totalBytes: allSerialized.reduce((sum, d) => sum + d.fileSize, 0),
    expiredCount: allSerialized.filter((d) => d.expiryStatus === 'expired').length,
    expiringSoonCount: allSerialized.filter((d) => d.expiryStatus === 'expiring_soon').length,
    starredCount: allSerialized.filter((d) => d.isStarred).length,
    categoryCounts: CATEGORIES.reduce((acc, cat) => {
      acc[cat] = allSerialized.filter((d) => d.category === cat).length;
      return acc;
    }, {}),
  };

  res.json({ documents: docs, summary });
});

app.get('/api/documents/reminders', requireAuth, (req, res) => {
  const rows = db
    .prepare('SELECT * FROM documents WHERE user_id = ? AND expiry_date IS NOT NULL')
    .all(req.user.id);
  const reminders = rows
    .map((r) => serializeDocument(r))
    .filter((d) => d.expiryStatus === 'expired' || d.expiryStatus === 'expiring_soon')
    .sort((a, b) => (a.daysRemaining ?? 9999) - (b.daysRemaining ?? 9999));

  res.json({ reminders });
});

app.post('/api/documents', requireAuth, upload.single('file'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Please select a file to upload.' });
    }

    const title = String(req.body.title || req.file.originalname).trim();
    const category = CATEGORIES.includes(req.body.category)
      ? req.body.category
      : CATEGORIES[0];
    const expiryDate = req.body.expiryDate ? String(req.body.expiryDate).trim() : null;
    const reminderDays = Math.max(1, Math.min(365, Number(req.body.reminderDays || 30)));
    const notes = String(req.body.notes || '').trim();
    const rawTags = String(req.body.tags || '');
    const tags = rawTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 10);

    const extractedText = extractTextFromBuffer(
      req.file.buffer,
      req.file.mimetype || '',
      req.file.originalname
    );
    const { encrypted, iv, authTag, sha256 } = encryptBuffer(req.file.buffer);
    const docId = crypto.randomUUID();
    const storageKey = `${req.user.id}_${docId}.enc`;
    fs.writeFileSync(path.join(VAULT_FILES_DIR, storageKey), encrypted);

    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO documents (
        id, user_id, title, original_filename, mime_type, file_size,
        category, tags_json, expiry_date, reminder_days, notes, extracted_text,
        storage_key, iv, auth_tag, sha256, is_starred, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    ).run(
      docId,
      req.user.id,
      title,
      req.file.originalname,
      req.file.mimetype || 'application/octet-stream',
      req.file.size,
      category,
      JSON.stringify(tags),
      expiryDate || null,
      reminderDays,
      notes,
      extractedText,
      storageKey,
      iv,
      authTag,
      sha256,
      now,
      now
    );

    const created = db.prepare('SELECT * FROM documents WHERE id = ?').get(docId);
    res.status(201).json({ document: serializeDocument(created) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to encrypt and store document.' });
  }
});

app.patch('/api/documents/:id', requireAuth, (req, res) => {
  const existing = db
    .prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  if (!existing) {
    return res.status(404).json({ error: 'Document not found.' });
  }

  const title = req.body.title !== undefined ? String(req.body.title).trim() : existing.title;
  const category =
    req.body.category && CATEGORIES.includes(req.body.category)
      ? req.body.category
      : existing.category;
  const expiryDate =
    req.body.expiryDate !== undefined
      ? req.body.expiryDate
        ? String(req.body.expiryDate).trim()
        : null
      : existing.expiry_date;
  const reminderDays =
    req.body.reminderDays !== undefined
      ? Math.max(1, Math.min(365, Number(req.body.reminderDays || 30)))
      : existing.reminder_days;
  const notes = req.body.notes !== undefined ? String(req.body.notes) : existing.notes;
  const isStarred =
    req.body.isStarred !== undefined ? (req.body.isStarred ? 1 : 0) : existing.is_starred;
  const tagsJson =
    req.body.tags !== undefined
      ? JSON.stringify(
          Array.isArray(req.body.tags)
            ? req.body.tags
            : String(req.body.tags)
                .split(',')
                .map((t) => t.trim())
                .filter(Boolean)
        )
      : existing.tags_json;

  db.prepare(
    `UPDATE documents
     SET title = ?, category = ?, tags_json = ?, expiry_date = ?, reminder_days = ?, notes = ?, is_starred = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`
  ).run(
    title || existing.title,
    category,
    tagsJson,
    expiryDate,
    reminderDays,
    notes,
    isStarred,
    new Date().toISOString(),
    existing.id,
    req.user.id
  );

  const updated = db.prepare('SELECT * FROM documents WHERE id = ?').get(existing.id);
  res.json({ document: serializeDocument(updated) });
});

app.delete('/api/documents/:id', requireAuth, (req, res) => {
  const existing = db
    .prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  if (!existing) {
    return res.status(404).json({ error: 'Document not found.' });
  }

  const filePath = path.join(VAULT_FILES_DIR, existing.storage_key);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
  db.prepare('DELETE FROM documents WHERE id = ? AND user_id = ?').run(existing.id, req.user.id);
  res.json({ ok: true });
});

app.get('/api/documents/:id/content', requireAuth, (req, res) => {
  const doc = db
    .prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  if (!doc) {
    return res.status(404).json({ error: 'Document not found.' });
  }

  const filePath = path.join(VAULT_FILES_DIR, doc.storage_key);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Encrypted payload missing from vault storage.' });
  }

  const encryptedBuf = fs.readFileSync(filePath);
  const plainBuf = decryptBuffer(encryptedBuf, doc.iv, doc.auth_tag);

  const disposition = req.query.disposition === 'attachment' ? 'attachment' : 'inline';
  const skipLog = req.query.silent === '1';
  if (!skipLog) {
    recordHistory({
      documentId: doc.id,
      userId: req.user.id,
      actorLabel: req.user.full_name,
      action: disposition === 'attachment' ? 'download' : 'preview',
      req,
    });
  }

  const safeFilename = doc.original_filename.replace(/["\r\n]/g, '_');
  res.setHeader('Content-Type', doc.mime_type || 'application/octet-stream');
  res.setHeader('Content-Disposition', `${disposition}; filename="${safeFilename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(plainBuf);
});

// AI-Powered Document Assistant
app.post('/api/ai/suggest-metadata', requireAuth, upload.single('file'), (req, res) => {
  const title = String(req.body.title || req.file?.originalname || '');
  const filename = String(req.file?.originalname || req.body.filename || '');
  const mimeType = String(req.file?.mimetype || req.body.mimeType || '');
  const text = req.file ? extractTextFromBuffer(req.file.buffer, mimeType, filename) : '';
  const suggestion = suggestCategoryAndTags({ title, filename, text });
  res.json(suggestion);
});

app.get('/api/ai/analyze/:id', requireAuth, (req, res) => {
  const docRow = db
    .prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  if (!docRow) {
    return res.status(404).json({ error: 'Document not found.' });
  }
  backfillExtractedTextForUser(req.user.id);
  const refreshed = db.prepare('SELECT * FROM documents WHERE id = ?').get(docRow.id);
  const doc = serializeDocument(refreshed, true);
  const analysis = analyzeDocumentIntelligence({ doc, text: doc.extractedText || '' });
  res.json({ analysis });
});

app.post('/api/ai/chat', requireAuth, (req, res) => {
  const question = String(req.body.question || '').trim();
  backfillExtractedTextForUser(req.user.id);
  const docs = db
    .prepare('SELECT * FROM documents WHERE user_id = ? ORDER BY updated_at DESC')
    .all(req.user.id)
    .map((r) => serializeDocument(r, true));

  const alerts = db
    .prepare('SELECT * FROM login_activity WHERE user_id = ? AND is_suspicious = 1 ORDER BY created_at DESC')
    .all(req.user.id);
  const sessions = db
    .prepare('SELECT * FROM sessions WHERE user_id = ? AND is_revoked = 0')
    .all(req.user.id);

  const response = answerVaultQuestion({
    question,
    user: sanitizeUser(req.user),
    documents: docs,
    alerts,
    sessions,
  });
  res.json(response);
});

// Download & Preview History
app.get('/api/history', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT h.*, d.title AS document_title, d.original_filename, d.category, d.mime_type
       FROM download_history h
       JOIN documents d ON d.id = h.document_id
       WHERE h.user_id = ?
       ORDER BY h.created_at DESC
       LIMIT 150`
    )
    .all(req.user.id);

  res.json({
    history: rows.map((r) => ({
      id: r.id,
      documentId: r.document_id,
      documentTitle: r.document_title,
      originalFilename: r.original_filename,
      category: r.category,
      mimeType: r.mime_type,
      actorLabel: r.actor_label,
      action: r.action,
      ipAddress: r.ip_address,
      userAgent: r.user_agent,
      createdAt: r.created_at,
    })),
  });
});

// Standard & End-to-End Encrypted Document Sharing
app.get('/api/shares', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT s.*, d.title AS document_title, d.original_filename, d.mime_type, d.category
       FROM share_links s
       JOIN documents d ON d.id = s.document_id
       WHERE s.user_id = ?
       ORDER BY s.created_at DESC`
    )
    .all(req.user.id);

  res.json({
    shares: rows.map((s) => ({
      id: s.id,
      documentId: s.document_id,
      documentTitle: s.document_title,
      originalFilename: s.original_filename,
      mimeType: s.mime_type,
      category: s.category,
      token: s.token,
      label: s.label,
      hasPasscode: Boolean(s.passcode_hash),
      e2eeEnabled: Boolean(s.e2ee_enabled),
      expiresAt: s.expires_at,
      maxDownloads: s.max_downloads,
      downloadCount: s.download_count,
      allowPreview: Boolean(s.allow_preview),
      revoked: Boolean(s.revoked),
      createdAt: s.created_at,
    })),
  });
});

app.post('/api/documents/:id/shares', requireAuth, (req, res) => {
  const doc = db
    .prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  if (!doc) {
    return res.status(404).json({ error: 'Document not found.' });
  }

  const label = String(req.body.label || `${doc.title} Share`).trim();
  const expiresInHours = Number(req.body.expiresInHours || 72);
  const maxDownloads = req.body.maxDownloads ? Math.max(1, Number(req.body.maxDownloads)) : null;
  const passcode = req.body.passcode ? String(req.body.passcode).trim() : '';
  const allowPreview = req.body.allowPreview !== false;

  const expiresAt =
    expiresInHours > 0
      ? new Date(Date.now() + expiresInHours * 3600 * 1000).toISOString()
      : null;

  const shareId = crypto.randomUUID();
  const token = crypto.randomBytes(14).toString('hex');
  const passcodeHash = passcode ? hashPassword(passcode) : null;
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO share_links (id, document_id, user_id, token, label, passcode_hash, expires_at, max_downloads, download_count, allow_preview, e2ee_enabled, revoked, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, 0, ?)`
  ).run(
    shareId,
    doc.id,
    req.user.id,
    token,
    label,
    passcodeHash,
    expiresAt,
    maxDownloads,
    allowPreview ? 1 : 0,
    now
  );

  const created = db.prepare('SELECT * FROM share_links WHERE id = ?').get(shareId);
  res.status(201).json({
    share: {
      id: created.id,
      documentId: created.document_id,
      documentTitle: doc.title,
      originalFilename: doc.original_filename,
      mimeType: doc.mime_type,
      category: doc.category,
      token: created.token,
      label: created.label,
      hasPasscode: Boolean(created.passcode_hash),
      e2eeEnabled: false,
      expiresAt: created.expires_at,
      maxDownloads: created.max_downloads,
      downloadCount: created.download_count,
      allowPreview: Boolean(created.allow_preview),
      revoked: Boolean(created.revoked),
      createdAt: created.created_at,
    },
  });
});

app.post('/api/documents/:id/e2ee-shares', requireAuth, upload.single('ciphertext'), (req, res) => {
  const doc = db
    .prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  if (!doc) {
    return res.status(404).json({ error: 'Document not found.' });
  }
  if (!req.file || !req.body.e2eeIv) {
    return res.status(400).json({ error: 'Client-encrypted ciphertext payload and IV are required.' });
  }

  const label = String(req.body.label || `${doc.title} (E2EE)`).trim();
  const expiresInHours = Number(req.body.expiresInHours || 72);
  const maxDownloads = req.body.maxDownloads ? Math.max(1, Number(req.body.maxDownloads)) : null;
  const passcode = req.body.passcode ? String(req.body.passcode).trim() : '';
  const allowPreview = req.body.allowPreview !== 'false';
  const e2eeIv = String(req.body.e2eeIv).trim();

  const expiresAt =
    expiresInHours > 0
      ? new Date(Date.now() + expiresInHours * 3600 * 1000).toISOString()
      : null;

  const shareId = crypto.randomUUID();
  const token = crypto.randomBytes(14).toString('hex');
  const passcodeHash = passcode ? hashPassword(passcode) : null;
  const blobKey = `${req.user.id}_${shareId}.e2ee`;
  fs.writeFileSync(path.join(E2EE_SHARES_DIR, blobKey), req.file.buffer);

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO share_links (
      id, document_id, user_id, token, label, passcode_hash, expires_at,
      max_downloads, download_count, allow_preview, e2ee_enabled, e2ee_iv, e2ee_blob_key, revoked, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 1, ?, ?, 0, ?)`
  ).run(
    shareId,
    doc.id,
    req.user.id,
    token,
    label,
    passcodeHash,
    expiresAt,
    maxDownloads,
    allowPreview ? 1 : 0,
    e2eeIv,
    blobKey,
    now
  );

  const created = db.prepare('SELECT * FROM share_links WHERE id = ?').get(shareId);
  res.status(201).json({
    share: {
      id: created.id,
      documentId: created.document_id,
      documentTitle: doc.title,
      originalFilename: doc.original_filename,
      mimeType: doc.mime_type,
      category: doc.category,
      token: created.token,
      label: created.label,
      hasPasscode: Boolean(created.passcode_hash),
      e2eeEnabled: true,
      expiresAt: created.expires_at,
      maxDownloads: created.max_downloads,
      downloadCount: created.download_count,
      allowPreview: Boolean(created.allow_preview),
      revoked: Boolean(created.revoked),
      createdAt: created.created_at,
    },
  });
});

app.delete('/api/shares/:id', requireAuth, (req, res) => {
  const existing = db
    .prepare('SELECT * FROM share_links WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  if (!existing) {
    return res.status(404).json({ error: 'Share link not found.' });
  }
  db.prepare('UPDATE share_links SET revoked = 1 WHERE id = ?').run(existing.id);
  if (existing.e2ee_blob_key) {
    const blobPath = path.join(E2EE_SHARES_DIR, existing.e2ee_blob_key);
    if (fs.existsSync(blobPath)) fs.unlinkSync(blobPath);
  }
  res.json({ ok: true });
});

// Public Share Endpoints
function validateShareAccess(token) {
  const share = db
    .prepare(
      `SELECT s.*, d.title AS doc_title, d.original_filename, d.mime_type, d.file_size, d.category,
              d.storage_key, d.iv, d.auth_tag, u.full_name AS owner_name
       FROM share_links s
       JOIN documents d ON d.id = s.document_id
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`
    )
    .get(token);

  if (!share) return { error: 'Share link does not exist.', status: 404 };
  if (share.revoked) return { error: 'This share link has been revoked by the owner.', status: 410 };
  if (share.expires_at && Date.now() > Date.parse(share.expires_at)) {
    return { error: 'This share link has expired.', status: 410 };
  }
  if (share.max_downloads !== null && share.download_count >= share.max_downloads) {
    return { error: 'Maximum download limit reached for this share link.', status: 410 };
  }
  return { share };
}

app.get('/api/public/share/:token', (req, res) => {
  const { share, error, status } = validateShareAccess(req.params.token);
  if (error) return res.status(status).json({ error });

  res.json({
    share: {
      label: share.label,
      ownerName: share.owner_name,
      documentTitle: share.doc_title,
      originalFilename: share.original_filename,
      mimeType: share.mime_type,
      fileSize: share.file_size,
      category: share.category,
      requiresPasscode: Boolean(share.passcode_hash),
      allowPreview: Boolean(share.allow_preview),
      e2eeEnabled: Boolean(share.e2ee_enabled),
      e2eeIv: share.e2ee_iv || null,
      expiresAt: share.expires_at,
      maxDownloads: share.max_downloads,
      downloadCount: share.download_count,
    },
  });
});

app.post('/api/public/share/:token/access', (req, res) => {
  const { share, error, status } = validateShareAccess(req.params.token);
  if (error) return res.status(status).json({ error });

  const passcode = String(req.body.passcode || '');
  if (share.passcode_hash && !verifyPassword(passcode, share.passcode_hash)) {
    return res.status(401).json({ error: 'Incorrect share passcode.' });
  }

  const mode = req.body.mode === 'preview' ? 'preview' : 'download';
  if (mode === 'preview' && !share.allow_preview) {
    return res.status(403).json({ error: 'Preview is disabled for this share link.' });
  }

  if (share.e2ee_enabled) {
    const blobPath = path.join(E2EE_SHARES_DIR, share.e2ee_blob_key || '');
    if (!fs.existsSync(blobPath)) {
      return res.status(404).json({ error: 'E2EE ciphertext payload missing.' });
    }
    const ciphertextBuf = fs.readFileSync(blobPath);
    if (mode === 'download') {
      db.prepare('UPDATE share_links SET download_count = download_count + 1 WHERE id = ?').run(share.id);
    }
    recordHistory({
      documentId: share.document_id,
      userId: share.user_id,
      actorLabel: `E2EE Share (${share.label})`,
      action: mode === 'preview' ? 'share_preview' : 'share_download',
      req,
    });
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('X-E2EE-IV', share.e2ee_iv);
    return res.send(ciphertextBuf);
  }

  const filePath = path.join(VAULT_FILES_DIR, share.storage_key);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Document file missing.' });
  }

  const plainBuf = decryptBuffer(fs.readFileSync(filePath), share.iv, share.auth_tag);

  if (mode === 'download') {
    db.prepare('UPDATE share_links SET download_count = download_count + 1 WHERE id = ?').run(share.id);
  }

  recordHistory({
    documentId: share.document_id,
    userId: share.user_id,
    actorLabel: `Shared Link (${share.label})`,
    action: mode === 'preview' ? 'share_preview' : 'share_download',
    req,
  });

  const safeFilename = share.original_filename.replace(/["\r\n]/g, '_');
  res.setHeader('Content-Type', share.mime_type || 'application/octet-stream');
  res.setHeader(
    'Content-Disposition',
    `${mode === 'preview' ? 'inline' : 'attachment'}; filename="${safeFilename}"`
  );
  res.send(plainBuf);
});

// Automatic & Manual Document Backups
app.get('/api/backups', requireAuth, (req, res) => {
  const rows = db
    .prepare('SELECT * FROM backups WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
    .all(req.user.id);
  res.json({
    settings: {
      autoBackupEnabled: Boolean(req.user.auto_backup_enabled),
      autoBackupIntervalHours: req.user.auto_backup_interval_hours,
      lastBackupAt: req.user.last_backup_at,
    },
    backups: rows.map((b) => ({
      id: b.id,
      triggerType: b.trigger_type,
      docCount: b.doc_count,
      totalBytes: b.total_bytes,
      checksum: b.checksum,
      status: b.status,
      createdAt: b.created_at,
    })),
  });
});

app.patch('/api/backups/settings', requireAuth, (req, res) => {
  const autoBackupEnabled =
    req.body.autoBackupEnabled !== undefined
      ? req.body.autoBackupEnabled
        ? 1
        : 0
      : req.user.auto_backup_enabled;
  const intervalHours =
    req.body.autoBackupIntervalHours !== undefined
      ? Math.max(1, Math.min(720, Number(req.body.autoBackupIntervalHours || 24)))
      : req.user.auto_backup_interval_hours;

  db.prepare(
    'UPDATE users SET auto_backup_enabled = ?, auto_backup_interval_hours = ? WHERE id = ?'
  ).run(autoBackupEnabled, intervalHours, req.user.id);

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json({
    settings: {
      autoBackupEnabled: Boolean(updated.auto_backup_enabled),
      autoBackupIntervalHours: updated.auto_backup_interval_hours,
      lastBackupAt: updated.last_backup_at,
    },
  });
});

app.post('/api/backups/run', requireAuth, async (req, res) => {
  try {
    const created = await createUserBackup(req.user.id, 'manual');
    res.status(201).json({
      backup: {
        id: created.id,
        triggerType: created.trigger_type,
        docCount: created.doc_count,
        totalBytes: created.total_bytes,
        checksum: created.checksum,
        status: created.status,
        createdAt: created.created_at,
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Backup snapshot failed.' });
  }
});

app.get('/api/backups/:id/download', requireAuth, (req, res) => {
  const backup = db
    .prepare('SELECT * FROM backups WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  if (!backup) {
    return res.status(404).json({ error: 'Backup snapshot not found.' });
  }

  try {
    const zipBuf = readBackupZipBuffer(backup);
    const stamp = backup.created_at.slice(0, 10);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="SafeVault_Backup_${stamp}_${backup.id.slice(0, 8)}.zip"`
    );
    res.send(zipBuf);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

app.post('/api/backups/:id/restore', requireAuth, async (req, res) => {
  const backup = db
    .prepare('SELECT * FROM backups WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  if (!backup) {
    return res.status(404).json({ error: 'Backup snapshot not found.' });
  }

  try {
    const result = await restoreFromBackup(req.user.id, backup);
    backfillExtractedTextForUser(req.user.id);
    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to restore from backup snapshot.' });
  }
});

app.delete('/api/backups/:id', requireAuth, (req, res) => {
  const backup = db
    .prepare('SELECT * FROM backups WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  if (!backup) {
    return res.status(404).json({ error: 'Backup snapshot not found.' });
  }
  const filePath = path.join(BACKUPS_DIR, backup.archive_key);
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  db.prepare('DELETE FROM backups WHERE id = ?').run(backup.id);
  res.json({ ok: true });
});

// Serve built frontend in production
const DIST_DIR = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

app.use((err, req, res, next) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'File exceeds the 25 MB upload limit.' });
  }
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`SafeVault server listening on http://localhost:${PORT}`);
  startAutoBackupScheduler();
});
