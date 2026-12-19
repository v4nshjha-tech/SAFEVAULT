import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { generateTotpCode } from '../server/crypto.mjs';
import { createSimplePdfBuffer } from '../server/samplePdf.mjs';

const TEST_PORT = 4199;
const BASE = `http://localhost:${TEST_PORT}`;

async function waitForHealth() {
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Server did not start in time');
}

async function run() {
  const srv = spawn(process.execPath, ['server/index.mjs'], {
    env: { ...process.env, PORT: String(TEST_PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  srv.stderr.on('data', (d) => process.stderr.write(d));

  try {
    await waitForHealth();
    console.log('1. Health check passed');

    const email = `verify_${Date.now()}@safevault.test`;
    const password = 'VaultTestPassword#2026';

    // 2. Register
    const regRes = await fetch(`${BASE}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0' },
      body: JSON.stringify({ email, fullName: 'Verifier User', password, seedStarter: false }),
    });
    assert.equal(regRes.status, 201);
    const regData = await regRes.json();
    let token = regData.token;
    assert.ok(token);
    console.log('2. Registration passed');

    // 3. Setup & Enable 2FA
    const setupRes = await fetch(`${BASE}/api/auth/2fa/setup`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(setupRes.status, 200);
    const setupData = await setupRes.json();
    assert.ok(setupData.secret && setupData.qrDataUrl.startsWith('data:image/png'));

    const code = generateTotpCode(setupData.secret);
    const enableRes = await fetch(`${BASE}/api/auth/2fa/enable`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    assert.equal(enableRes.status, 200);
    const enableData = await enableRes.json();
    assert.equal(enableData.user.totpEnabled, true);
    assert.equal(enableData.recoveryCodes.length, 8);
    console.log('3. 2FA QR setup & TOTP activation passed');

    // 4. Login with 2FA challenge from a second device/browser (triggers suspicious alert & device tracking)
    const loginRes = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2) Safari/605.1',
      },
      body: JSON.stringify({ email, password }),
    });
    const loginData = await loginRes.json();
    assert.equal(loginData.requires2fa, true);

    const verify2faRes = await fetch(`${BASE}/api/auth/verify-2fa`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2) Safari/605.1',
      },
      body: JSON.stringify({
        challengeToken: loginData.challengeToken,
        code: generateTotpCode(setupData.secret),
      }),
    });
    assert.equal(verify2faRes.status, 200);
    const verify2faData = await verify2faRes.json();
    token = verify2faData.token;
    assert.ok(verify2faData.suspiciousAlert, 'Expected suspicious alert for unrecognized device');
    console.log('4. 2FA login challenge + suspicious device alert detection passed');

    // 5. Security Center: timeout update, WebAuthn options, device management, alert ack
    const timeoutRes = await fetch(`${BASE}/api/security/settings`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionTimeoutMinutes: 30 }),
    });
    assert.equal(timeoutRes.status, 200);
    assert.equal((await timeoutRes.json()).user.sessionTimeoutMinutes, 30);

    const webauthnOptsRes = await fetch(`${BASE}/api/auth/webauthn/register/options`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(webauthnOptsRes.status, 200);
    const webauthnOpts = await webauthnOptsRes.json();
    assert.ok(webauthnOpts.options.challenge && webauthnOpts.challengeId);

    const secOverviewRes = await fetch(`${BASE}/api/security/overview`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const secOverview = await secOverviewRes.json();
    assert.equal(secOverview.sessions.length, 2);
    assert.ok(secOverview.unacknowledgedAlerts.length >= 1);

    await fetch(`${BASE}/api/security/sessions/revoke-others`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const secAfterRevoke = await (
      await fetch(`${BASE}/api/security/overview`, { headers: { Authorization: `Bearer ${token}` } })
    ).json();
    assert.equal(secAfterRevoke.sessions.length, 1);
    console.log('5. Security timeout, WebAuthn options, and device revocation passed');

    // 6. Upload PDF with expiry reminder & AI metadata suggestion
    const pdfBuf = createSimplePdfBuffer({
      title: 'Verification Passport Certificate',
      lines: [
        '## TEST PASSPORT RECORD',
        'Document Number: SV-PASS-772190',
        'Verified AES-256-GCM upload & preview.',
      ],
    });
    const suggestForm = new FormData();
    suggestForm.append('file', new Blob([pdfBuf], { type: 'application/pdf' }), 'passport_verify.pdf');
    const suggestRes = await fetch(`${BASE}/api/ai/suggest-metadata`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: suggestForm,
    });
    const suggestData = await suggestRes.json();
    assert.equal(suggestData.suggestedCategory, 'Identity & Passports');

    const form = new FormData();
    form.append('file', new Blob([pdfBuf], { type: 'application/pdf' }), 'verify_cert.pdf');
    form.append('title', 'Verification Passport Certificate');
    form.append('category', 'Identity & Passports');
    const soonDate = new Date(Date.now() + 5 * 86400 * 1000).toISOString().slice(0, 10);
    form.append('expiryDate', soonDate);
    form.append('reminderDays', '30');
    form.append('tags', 'verified, pdf');

    const upRes = await fetch(`${BASE}/api/documents`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    assert.equal(upRes.status, 201);
    const doc = (await upRes.json()).document;
    assert.equal(doc.expiryStatus, 'expiring_soon');
    console.log('6. AI auto-classification & encrypted PDF upload passed');

    // 7. AI Document Analysis & AI Vault Chat
    const analyzeRes = await fetch(`${BASE}/api/ai/analyze/${doc.id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const analyzeData = await analyzeRes.json();
    assert.ok(analyzeData.analysis.insights.some((i) => i.includes('SV-PASS-772190')));

    const chatRes = await fetch(`${BASE}/api/ai/chat`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Which documents expire soon?' }),
    });
    const chatData = await chatRes.json();
    assert.ok(chatData.citedDocuments.some((d) => d.id === doc.id));
    console.log('7. Vault AI analysis & natural-language Q&A passed');

    // 8. Expiry reminders & inline PDF decryption stream
    const remRes = await fetch(`${BASE}/api/documents/reminders`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const remData = await remRes.json();
    assert.equal(remData.reminders.length, 1);

    const prevRes = await fetch(`${BASE}/api/documents/${doc.id}/content?disposition=inline`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(prevRes.status, 200);
    assert.equal(prevRes.headers.get('content-type'), 'application/pdf');
    const prevBytes = Buffer.from(await prevRes.arrayBuffer());
    assert.ok(prevBytes.toString('utf8').startsWith('%PDF-1.4'));
    console.log('8. Expiry reminder & inline PDF decryption stream passed');

    // 9. E2EE Client-Side Encrypted Share Link
    const rawKey = crypto.randomBytes(32);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', rawKey, iv);
    const ciphertext = Buffer.concat([cipher.update(pdfBuf), cipher.final(), cipher.getAuthTag()]);

    const e2eeForm = new FormData();
    e2eeForm.append('ciphertext', new Blob([ciphertext]), 'payload.e2ee');
    e2eeForm.append('e2eeIv', iv.toString('base64url'));
    e2eeForm.append('label', 'Zero-Knowledge Share');
    e2eeForm.append('passcode', '9988');
    e2eeForm.append('expiresInHours', '24');

    const e2eeRes = await fetch(`${BASE}/api/documents/${doc.id}/e2ee-shares`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: e2eeForm,
    });
    assert.equal(e2eeRes.status, 201);
    const e2eeShare = (await e2eeRes.json()).share;
    assert.equal(e2eeShare.e2eeEnabled, true);

    const pubFail = await fetch(`${BASE}/api/public/share/${e2eeShare.token}/access`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'wrong', mode: 'download' }),
    });
    assert.equal(pubFail.status, 401);

    const pubOk = await fetch(`${BASE}/api/public/share/${e2eeShare.token}/access`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: '9988', mode: 'download' }),
    });
    assert.equal(pubOk.status, 200);
    const returnedIv = Buffer.from(pubOk.headers.get('X-E2EE-IV'), 'base64url');
    const returnedCipher = Buffer.from(await pubOk.arrayBuffer());
    const authTag = returnedCipher.subarray(returnedCipher.length - 16);
    const bodyCipher = returnedCipher.subarray(0, returnedCipher.length - 16);
    const decipher = crypto.createDecipheriv('aes-256-gcm', rawKey, returnedIv);
    decipher.setAuthTag(authTag);
    const decryptedPdf = Buffer.concat([decipher.update(bodyCipher), decipher.final()]);
    assert.equal(decryptedPdf.equals(pdfBuf), true);
    console.log('9. Zero-Knowledge E2EE Share & client decryption passed');

    // 10. Download & preview audit history
    const histRes = await fetch(`${BASE}/api/history`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const histData = await histRes.json();
    assert.ok(histData.history.some((h) => h.action === 'preview'));
    assert.ok(histData.history.some((h) => h.action === 'share_download'));
    console.log('10. Download & preview audit history passed');

    // 11. Encrypted ZIP backup & restore
    const bakRun = await fetch(`${BASE}/api/backups/run`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(bakRun.status, 201);
    const backup = (await bakRun.json()).backup;
    assert.equal(backup.docCount, 1);

    await fetch(`${BASE}/api/documents/${doc.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });

    const restoreRes = await fetch(`${BASE}/api/backups/${backup.id}/restore`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const restoreData = await restoreRes.json();
    assert.equal(restoreData.restoredCount, 1);
    console.log('11. Encrypted ZIP backup & restore passed');

    console.log('\nALL 11 SAFEVAULT SECURITY + AI END-TO-END CHECKS PASSED!');
  } finally {
    srv.kill();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
