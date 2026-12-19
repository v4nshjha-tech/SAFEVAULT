import crypto from 'node:crypto';
import { db } from './db.mjs';
import { createSignedToken } from './crypto.mjs';

export function parseClientDevice(req) {
  const ua = String(req.headers['user-agent'] || 'Unknown Browser');
  const ip =
    (req.headers['x-forwarded-for'] && String(req.headers['x-forwarded-for']).split(',')[0].trim()) ||
    req.socket?.remoteAddress ||
    '127.0.0.1';

  let os = 'Unknown OS';
  if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua) && !/iPhone|iPad/i.test(ua)) os = 'macOS';
  else if (/iPhone|iPad|iOS/i.test(ua)) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Web Client';
  if (/Edg\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';
  else if (/node|undici|fetch/i.test(ua)) browser = 'API Client';

  const isMobile = /Mobile|Android|iPhone|iPad/i.test(ua);
  const deviceName = `${browser} on ${os}${isMobile ? ' (Mobile)' : ''}`;

  return {
    deviceName,
    browser,
    os,
    ipAddress: ip,
    userAgent: ua.slice(0, 180),
  };
}

export function createSessionAndToken({ user, authMethod = 'password', req }) {
  const meta = parseClientDevice(req);
  const sessionId = crypto.randomUUID();
  const now = new Date();
  const timeoutMinutes = user.session_timeout_minutes ?? 15;
  const ttlSeconds = timeoutMinutes > 0 ? Math.max(timeoutMinutes * 60, 300) : 60 * 60 * 24 * 7;
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000).toISOString();

  db.prepare(
    `INSERT INTO sessions (
      id, user_id, device_name, browser, os, ip_address, user_agent, auth_method,
      is_revoked, created_at, last_active_at, expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
  ).run(
    sessionId,
    user.id,
    meta.deviceName,
    meta.browser,
    meta.os,
    meta.ipAddress,
    meta.userAgent,
    authMethod,
    now.toISOString(),
    now.toISOString(),
    expiresAt
  );

  const token = createSignedToken(
    {
      sub: user.id,
      sv: user.session_version,
      sid: sessionId,
      scope: 'session',
    },
    60 * 60 * 24 * 7
  );

  return { token, sessionId, deviceMeta: meta };
}

export function recordLoginActivity({ user, email, eventType, req }) {
  const meta = parseClientDevice(req);
  const now = new Date();
  const nowIso = now.toISOString();
  const fifteenMinsAgo = new Date(now.getTime() - 15 * 60 * 1000).toISOString();

  let isSuspicious = 0;
  let suspiciousReason = '';

  if (user) {
    if (eventType === 'login_failed' || eventType === '2fa_failed') {
      const recentFails = db
        .prepare(
          `SELECT COUNT(*) AS count FROM login_activity
           WHERE user_id = ? AND event_type IN ('login_failed', '2fa_failed') AND created_at >= ?`
        )
        .get(user.id, fifteenMinsAgo).count;
      if (recentFails >= 2) {
        isSuspicious = 1;
        suspiciousReason = `Multiple failed authentication attempts (${recentFails + 1}) within 15 minutes.`;
      }
    } else if (
      eventType === 'login_success' ||
      eventType === '2fa_success' ||
      eventType === 'biometric_login'
    ) {
      const priorSuccesses = db
        .prepare(
          `SELECT device_name, ip_address FROM login_activity
           WHERE user_id = ? AND event_type IN ('login_success', '2fa_success', 'biometric_login')
           ORDER BY created_at DESC LIMIT 20`
        )
        .all(user.id);

      if (priorSuccesses.length > 0) {
        const knownDevice = priorSuccesses.some((p) => p.device_name === meta.deviceName);
        const knownIp = priorSuccesses.some((p) => p.ip_address === meta.ipAddress);
        if (!knownDevice && !knownIp) {
          isSuspicious = 1;
          suspiciousReason = `Unrecognized device (${meta.deviceName}) and new IP (${meta.ipAddress}).`;
        } else if (!knownDevice) {
          isSuspicious = 1;
          suspiciousReason = `Sign-in from an unrecognized browser/device (${meta.deviceName}).`;
        } else if (!knownIp) {
          isSuspicious = 1;
          suspiciousReason = `Sign-in from a new network IP address (${meta.ipAddress}).`;
        }
      }

      const recentFails = db
        .prepare(
          `SELECT COUNT(*) AS count FROM login_activity
           WHERE user_id = ? AND event_type IN ('login_failed', '2fa_failed') AND created_at >= ?`
        )
        .get(user.id, fifteenMinsAgo).count;
      if (!isSuspicious && recentFails >= 2) {
        isSuspicious = 1;
        suspiciousReason = `Successful login immediately preceded by ${recentFails} failed attempts.`;
      }
    }
  }

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO login_activity (
      id, user_id, email, event_type, device_name, browser, os, ip_address, user_agent,
      is_suspicious, suspicious_reason, acknowledged, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(
    id,
    user?.id || null,
    email,
    eventType,
    meta.deviceName,
    meta.browser,
    meta.os,
    meta.ipAddress,
    meta.userAgent,
    isSuspicious,
    suspiciousReason,
    nowIso
  );

  return { id, isSuspicious: Boolean(isSuspicious), suspiciousReason };
}
