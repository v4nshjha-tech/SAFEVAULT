import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { db, VAULT_FILES_DIR, BACKUPS_DIR } from './db.mjs';
import { encryptBuffer, decryptBuffer } from './crypto.mjs';

export async function createUserBackup(userId, triggerType = 'manual') {
  const docs = db
    .prepare('SELECT * FROM documents WHERE user_id = ? ORDER BY created_at DESC')
    .all(userId);

  const zip = new JSZip();
  const manifest = [];

  for (const doc of docs) {
    const filePath = path.join(VAULT_FILES_DIR, doc.storage_key);
    if (!fs.existsSync(filePath)) continue;
    const encryptedBuf = fs.readFileSync(filePath);
    const plainBuf = decryptBuffer(encryptedBuf, doc.iv, doc.auth_tag);

    const safeFolder = doc.category.replace(/[^a-zA-Z0-9_-]+/g, '_');
    const archiveName = `documents/${safeFolder}/${doc.id}_${doc.original_filename}`;
    zip.file(archiveName, plainBuf);

    manifest.push({
      id: doc.id,
      title: doc.title,
      original_filename: doc.original_filename,
      mime_type: doc.mime_type,
      file_size: doc.file_size,
      category: doc.category,
      tags: JSON.parse(doc.tags_json || '[]'),
      expiry_date: doc.expiry_date,
      reminder_days: doc.reminder_days,
      notes: doc.notes,
      sha256: doc.sha256,
      is_starred: Boolean(doc.is_starred),
      archive_path: archiveName,
      created_at: doc.created_at,
    });
  }

  zip.file(
    'manifest.json',
    JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        userId,
        triggerType,
        documentCount: manifest.length,
        documents: manifest,
      },
      null,
      2
    )
  );

  const zipBuffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const { encrypted, iv, authTag, sha256 } = encryptBuffer(zipBuffer);
  const backupId = crypto.randomUUID();
  const archiveKey = `${userId}_${backupId}.svbak`;
  fs.writeFileSync(path.join(BACKUPS_DIR, archiveKey), encrypted);

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO backups (id, user_id, trigger_type, doc_count, total_bytes, archive_key, iv, auth_tag, checksum, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)`
  ).run(
    backupId,
    userId,
    triggerType,
    manifest.length,
    zipBuffer.length,
    archiveKey,
    iv,
    authTag,
    sha256,
    now
  );

  db.prepare('UPDATE users SET last_backup_at = ? WHERE id = ?').run(now, userId);

  return db.prepare('SELECT * FROM backups WHERE id = ?').get(backupId);
}

export function readBackupZipBuffer(backupRow) {
  const filePath = path.join(BACKUPS_DIR, backupRow.archive_key);
  if (!fs.existsSync(filePath)) {
    throw new Error('Backup archive file missing from disk');
  }
  const encrypted = fs.readFileSync(filePath);
  return decryptBuffer(encrypted, backupRow.iv, backupRow.auth_tag);
}

export async function restoreFromBackup(userId, backupRow) {
  const zipBuf = readBackupZipBuffer(backupRow);
  const zip = await JSZip.loadAsync(zipBuf);
  const manifestFile = zip.file('manifest.json');
  if (!manifestFile) {
    throw new Error('Backup manifest is missing');
  }
  const manifest = JSON.parse(await manifestFile.async('string'));
  let restoredCount = 0;

  for (const item of manifest.documents || []) {
    const existing = db
      .prepare('SELECT id FROM documents WHERE id = ? AND user_id = ?')
      .get(item.id, userId);
    if (existing) continue;

    const entry = zip.file(item.archive_path);
    if (!entry) continue;
    const plainBuf = await entry.async('nodebuffer');
    const { encrypted, iv, authTag, sha256 } = encryptBuffer(plainBuf);

    const newStorageKey = `${userId}_${item.id}.enc`;
    fs.writeFileSync(path.join(VAULT_FILES_DIR, newStorageKey), encrypted);

    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO documents (
        id, user_id, title, original_filename, mime_type, file_size,
        category, tags_json, expiry_date, reminder_days, notes,
        storage_key, iv, auth_tag, sha256, is_starred, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      item.id,
      userId,
      item.title,
      item.original_filename,
      item.mime_type,
      plainBuf.length,
      item.category,
      JSON.stringify(item.tags || []),
      item.expiry_date || null,
      item.reminder_days ?? 30,
      item.notes || '',
      newStorageKey,
      iv,
      authTag,
      sha256,
      item.is_starred ? 1 : 0,
      item.created_at || now,
      now
    );
    restoredCount++;
  }

  return { restoredCount, totalInBackup: (manifest.documents || []).length };
}

export function startAutoBackupScheduler() {
  const CHECK_INTERVAL_MS = 60 * 1000;
  const runTick = async () => {
    try {
      const users = db
        .prepare(
          'SELECT id, auto_backup_interval_hours, last_backup_at FROM users WHERE auto_backup_enabled = 1'
        )
        .all();
      const nowMs = Date.now();
      for (const user of users) {
        const docCount = db
          .prepare('SELECT COUNT(*) AS count FROM documents WHERE user_id = ?')
          .get(user.id).count;
        if (docCount === 0) continue;

        const intervalMs = (user.auto_backup_interval_hours || 24) * 3600 * 1000;
        const lastMs = user.last_backup_at ? Date.parse(user.last_backup_at) : 0;
        if (!lastMs || nowMs - lastMs >= intervalMs) {
          await createUserBackup(user.id, 'auto');
        }
      }
    } catch (err) {
      console.error('[AutoBackup] Scheduler error:', err.message);
    }
  };

  // Run once shortly after boot, then every minute
  const bootTimer = setTimeout(runTick, 5000);
  bootTimer.unref?.();
  const interval = setInterval(runTick, CHECK_INTERVAL_MS);
  interval.unref?.();
}
