import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db, VAULT_FILES_DIR } from './db.mjs';
import { encryptBuffer, hashPassword } from './crypto.mjs';
import { createSimplePdfBuffer } from './samplePdf.mjs';
import { extractTextFromBuffer } from './aiAssistant.mjs';
import { createUserBackup } from './backupService.mjs';

function daysFromNowIso(days) {
  const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return date.toISOString().slice(0, 10);
}

export async function seedStarterDocumentsForUser(userId, fullName = 'Vault Owner') {
  const existing = db
    .prepare('SELECT COUNT(*) AS count FROM documents WHERE user_id = ?')
    .get(userId).count;
  if (existing > 0) return;

  const sampleDocs = [
    {
      title: 'International Passport (Primary)',
      filename: 'International_Passport_2027.pdf',
      category: 'Identity & Passports',
      tags: ['passport', 'travel', 'government-id'],
      expiryDate: daysFromNowIso(12),
      reminderDays: 30,
      isStarred: 1,
      notes: 'Renewal window opens 6 months before international travel. Keep digital certified copy synced.',
      pdfLines: [
        '## PASSPORT SUMMARY RECORD',
        `Holder Name: ${fullName}`,
        'Document Number: SV-PASS-8849201',
        'Issuing Authority: National Passport Office',
        `Expiry Alert Threshold: ${daysFromNowIso(12)}`,
        '',
        '## VERIFICATION METADATA',
        'Status: Active - Expiring Soon (Reminder Armed)',
        'Encryption: AES-256-GCM Authenticated Vault Storage',
        'Biometric Chip Verified: Yes',
      ],
    },
    {
      title: 'Comprehensive Health & Life Insurance Policy',
      filename: 'Health_Insurance_Policy_2026.pdf',
      category: 'Insurance & Health',
      tags: ['medical', 'policy', 'annual'],
      expiryDate: daysFromNowIso(45),
      reminderDays: 60,
      isStarred: 1,
      notes: 'Includes emergency evacuation & outpatient dental coverage.',
      pdfLines: [
        '## POLICY CERTIFICATE',
        `Policyholder: ${fullName}`,
        'Plan Tier: Titanium Shield Global',
        'Policy ID: HLTH-2026-99310',
        `Renewal Due Date: ${daysFromNowIso(45)}`,
        '',
        '## COVERAGE HIGHLIGHTS',
        '- Worldwide Hospitalization: $1,500,000 limit',
        '- Preventive Diagnostics: 100% Covered',
        '- 24/7 Emergency Telehealth Included',
      ],
    },
    {
      title: 'FY 2025-2026 Audited Tax Return',
      filename: 'Tax_Return_Summary_FY25.pdf',
      category: 'Financial & Tax',
      tags: ['tax', 'irs', 'audited'],
      expiryDate: null,
      reminderDays: 30,
      isStarred: 0,
      notes: 'Signed CPA verification filing and acknowledgment receipt.',
      pdfLines: [
        '## ANNUAL TAX FILING ACKNOWLEDGMENT',
        `Taxpayer: ${fullName}`,
        'Filing Reference: TX-2026-44019-A',
        'Assessment Status: Verified & Settled',
        '',
        '## ARCHIVE RETENTION',
        'Recommended retention: 7 years inside encrypted cold backup.',
      ],
    },
    {
      title: 'Residential Smart-Lease Agreement',
      filename: 'Residential_Lease_Agreement.pdf',
      category: 'Legal & Property',
      tags: ['lease', 'property', 'signed'],
      expiryDate: daysFromNowIso(-4),
      reminderDays: 30,
      isStarred: 0,
      notes: 'Expired 4 days ago — pending landlord addendum upload.',
      pdfLines: [
        '## EXECUTED LEASE AGREEMENT',
        `Lessee: ${fullName}`,
        'Property Unit: Skyview Tower, Suite 14B',
        `Lease End Date: ${daysFromNowIso(-4)}`,
        '',
        '## CLAUSES',
        '1. Security Deposit held in escrow account.',
        '2. 30-day renewal notice required prior to term end.',
      ],
    },
    {
      title: 'Cloud Architecture & Security Certification',
      filename: 'Security_Certification_Credential.pdf',
      category: 'Education & Career',
      tags: ['certificate', 'security', 'credential'],
      expiryDate: daysFromNowIso(210),
      reminderDays: 45,
      isStarred: 0,
      notes: 'Credential ID verified for enterprise audits.',
      pdfLines: [
        '## PROFESSIONAL CREDENTIAL',
        `Recipient: ${fullName}`,
        'Credential: Zero-Trust Cloud Security Architect',
        `Valid Through: ${daysFromNowIso(210)}`,
        '',
        '## ISSUER VERIFICATION',
        'Digital Signature: Verified SHA-256 Digest',
      ],
    },
  ];

  const insertedIds = [];
  const now = new Date();

  for (let i = 0; i < sampleDocs.length; i++) {
    const item = sampleDocs[i];
    const pdfBuf = createSimplePdfBuffer({
      title: item.title,
      subtitle: `Category: ${item.category} | SafeVault Encrypted Record`,
      lines: item.pdfLines,
    });
    const extractedText = extractTextFromBuffer(pdfBuf, 'application/pdf', item.filename);
    const { encrypted, iv, authTag, sha256 } = encryptBuffer(pdfBuf);
    const docId = crypto.randomUUID();
    const storageKey = `${userId}_${docId}.enc`;
    fs.writeFileSync(path.join(VAULT_FILES_DIR, storageKey), encrypted);

    const createdAt = new Date(now.getTime() - (sampleDocs.length - i) * 3600 * 1000 * 6).toISOString();
    db.prepare(
      `INSERT INTO documents (
        id, user_id, title, original_filename, mime_type, file_size,
        category, tags_json, expiry_date, reminder_days, notes, extracted_text,
        storage_key, iv, auth_tag, sha256, is_starred, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'application/pdf', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      docId,
      userId,
      item.title,
      item.filename,
      pdfBuf.length,
      item.category,
      JSON.stringify(item.tags),
      item.expiryDate,
      item.reminderDays,
      item.notes,
      extractedText,
      storageKey,
      iv,
      authTag,
      sha256,
      item.isStarred,
      createdAt,
      createdAt
    );

    insertedIds.push(docId);

    db.prepare(
      `INSERT INTO download_history (id, document_id, user_id, actor_label, action, ip_address, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      docId,
      userId,
      fullName,
      i % 2 === 0 ? 'preview' : 'download',
      '192.168.1.24',
      'SafeVault Web Client',
      new Date(now.getTime() - (i + 1) * 3600 * 1000).toISOString()
    );
  }

  if (insertedIds[1]) {
    db.prepare(
      `INSERT INTO share_links (id, document_id, user_id, token, label, passcode_hash, expires_at, max_downloads, download_count, allow_preview, revoked, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, 5, 1, 1, 0, ?)`
    ).run(
      crypto.randomUUID(),
      insertedIds[1],
      userId,
      crypto.randomBytes(12).toString('hex'),
      'HR Benefits Verification Link',
      new Date(now.getTime() + 7 * 24 * 3600 * 1000).toISOString(),
      now.toISOString()
    );
  }

  await createUserBackup(userId, 'auto');
}

export async function ensureDemoUser() {
  const demoEmail = 'alex.mercer@safevault.io';
  let user = db.prepare('SELECT * FROM users WHERE email = ?').get(demoEmail);
  if (!user) {
    const userId = crypto.randomUUID();
    const now = new Date();
    db.prepare(
      `INSERT INTO users (id, email, full_name, password_hash, totp_enabled, auto_backup_enabled, auto_backup_interval_hours, session_timeout_minutes, created_at)
       VALUES (?, ?, ?, ?, 0, 1, 24, 15, ?)`
    ).run(userId, demoEmail, 'Alex Mercer', hashPassword('SafeVault@2026!'), now.toISOString());
    await seedStarterDocumentsForUser(userId, 'Alex Mercer');

    // Seed sample device & security telemetry for demo exploration
    db.prepare(
      `INSERT INTO sessions (id, user_id, device_name, browser, os, ip_address, user_agent, auth_method, is_revoked, created_at, last_active_at, expires_at)
       VALUES (?, ?, 'Safari on iOS (Mobile)', 'Safari', 'iOS', '172.16.40.18', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2)', 'biometric', 0, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      userId,
      new Date(now.getTime() - 2 * 3600 * 1000).toISOString(),
      new Date(now.getTime() - 18 * 60 * 1000).toISOString(),
      new Date(now.getTime() + 7 * 24 * 3600 * 1000).toISOString()
    );

    db.prepare(
      `INSERT INTO login_activity (id, user_id, email, event_type, device_name, browser, os, ip_address, user_agent, is_suspicious, suspicious_reason, acknowledged, created_at)
       VALUES (?, ?, ?, 'login_failed', 'Firefox on Linux', 'Firefox', 'Linux', '198.51.100.77', 'Mozilla/5.0 (X11; Linux x86_64)', 1, 'Unrecognized Linux client attempted login with incorrect password.', 0, ?)`
    ).run(
      crypto.randomUUID(),
      userId,
      demoEmail,
      new Date(now.getTime() - 45 * 60 * 1000).toISOString()
    );

    user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  }
  return user;
}
