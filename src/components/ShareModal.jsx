import React, { useState } from 'react';
import { Share2, X, Copy, Check, Lock, Link2, ShieldCheck } from 'lucide-react';
import { apiRequest, getDocumentContentUrl } from '../lib/api';
import { encryptForE2EEShare } from '../lib/e2ee';

export default function ShareModal({ doc, onClose, onCreated }) {
  const [label, setLabel] = useState(`${doc.title} External Share`);
  const [expiresInHours, setExpiresInHours] = useState(72);
  const [maxDownloads, setMaxDownloads] = useState('');
  const [passcode, setPasscode] = useState('');
  const [allowPreview, setAllowPreview] = useState(true);
  const [useE2ee, setUseE2ee] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [createdShare, setCreatedShare] = useState(null);
  const [e2eeKeyFragment, setE2eeKeyFragment] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  async function handleCreate(e) {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      if (useE2ee && window.crypto?.subtle) {
        const plainRes = await fetch(
          getDocumentContentUrl(doc.id, { disposition: 'inline', silent: true })
        );
        if (!plainRes.ok) throw new Error('Unable to read document for client-side encryption.');
        const plainBuf = await plainRes.arrayBuffer();
        const { ciphertextBlob, ivBase64Url, keyBase64Url } = await encryptForE2EEShare(plainBuf);

        const form = new FormData();
        form.append('ciphertext', ciphertextBlob, 'payload.e2ee');
        form.append('e2eeIv', ivBase64Url);
        form.append('label', label);
        form.append('expiresInHours', String(expiresInHours));
        if (maxDownloads) form.append('maxDownloads', String(maxDownloads));
        if (passcode.trim()) form.append('passcode', passcode.trim());
        form.append('allowPreview', String(allowPreview));

        const res = await apiRequest(`/api/documents/${doc.id}/e2ee-shares`, {
          method: 'POST',
          body: form,
        });
        setE2eeKeyFragment(keyBase64Url);
        setCreatedShare(res.share);
        onCreated?.(res.share);
      } else {
        const res = await apiRequest(`/api/documents/${doc.id}/shares`, {
          method: 'POST',
          body: JSON.stringify({
            label,
            expiresInHours,
            maxDownloads: maxDownloads ? Number(maxDownloads) : null,
            passcode: passcode.trim() || null,
            allowPreview,
          }),
        });
        setCreatedShare(res.share);
        onCreated?.(res.share);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  const shareUrl = createdShare
    ? `${window.location.origin}/?share=${createdShare.token}${
        e2eeKeyFragment ? `#e2ee=${e2eeKeyFragment}` : ''
      }`
    : '';

  async function copyUrl() {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-3 sm:p-5">
      <div className="glass-panel w-full max-w-lg rounded-3xl p-5 sm:p-7 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-5">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-cyan-500/15 border border-cyan-400/30 p-2.5 text-cyan-300">
              <Share2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">Create Encrypted Share Link</h2>
              <p className="text-xs text-slate-400 truncate max-w-[260px] sm:max-w-xs">
                {doc.title}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-700 bg-slate-900 p-2 text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs sm:text-sm text-rose-200">
            {error}
          </div>
        )}

        {createdShare ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                <Link2 className="h-4 w-4" />
                <span>
                  {createdShare.e2eeEnabled
                    ? 'End-to-End Encrypted Share Link Active'
                    : 'Zero-Trust Share Link Active'}
                </span>
              </div>
              <p className="text-xs text-slate-300">
                {createdShare.e2eeEnabled
                  ? 'The AES-256-GCM decryption key lives exclusively in the #e2ee URL fragment and is never sent to the server.'
                  : 'Anyone with this link can access the file until expiration or revocation.'}
              </p>
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 p-2.5">
              <input
                type="text"
                readOnly
                value={shareUrl}
                className="flex-1 bg-transparent text-xs font-mono text-cyan-200 focus:outline-none"
              />
              <button
                type="button"
                onClick={copyUrl}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:brightness-110 shrink-0"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <a
                href={shareUrl}
                target="_blank"
                rel="noreferrer"
                className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-medium text-slate-200 hover:border-cyan-400/50"
              >
                Test Link
              </a>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-slate-800 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCreate} className="space-y-4">
            <label className="flex items-start gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 cursor-pointer">
              <input
                type="checkbox"
                checked={useE2ee}
                onChange={(e) => setUseE2ee(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-emerald-400"
              />
              <div>
                <span className="text-xs font-semibold text-emerald-200 flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-emerald-300" />
                  End-to-End Encrypted (Zero-Knowledge Browser Key)
                </span>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  Encrypts file in your browser via Web Crypto AES-256-GCM; server stores only ciphertext.
                </p>
              </div>
            </label>

            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                Recipient / Purpose Label
              </label>
              <input
                type="text"
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                  Link Expiration
                </label>
                <select
                  value={expiresInHours}
                  onChange={(e) => setExpiresInHours(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
                >
                  <option value={1}>1 hour</option>
                  <option value={24}>24 hours</option>
                  <option value={72}>3 days</option>
                  <option value={168}>7 days</option>
                  <option value={720}>30 days</option>
                  <option value={0}>Never expires</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                  Max Downloads (Optional)
                </label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={maxDownloads}
                  onChange={(e) => setMaxDownloads(e.target.value)}
                  placeholder="Unlimited"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                <Lock className="h-3.5 w-3.5 text-cyan-400" />
                <span>Optional Access Passcode</span>
              </label>
              <input
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Leave blank for link-only access"
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <label className="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-900/60 p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={allowPreview}
                onChange={(e) => setAllowPreview(e.target.checked)}
                className="h-4 w-4 accent-cyan-400"
              />
              <span className="text-xs text-slate-300">
                Allow recipient to preview PDF / images inside browser before downloading
              </span>
            </label>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:brightness-110 disabled:opacity-50"
              >
                {submitting ? 'Encrypting & Generating...' : 'Generate Share Link'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
