import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Lock,
  Download,
  Eye,
  FileText,
  AlertTriangle,
  Clock,
  ArrowLeft,
} from 'lucide-react';
import { formatBytes, formatDateTime } from '../lib/api';
import { decryptFromE2EEShare } from '../lib/e2ee';

export default function PublicShareView({ token, onExitShare }) {
  const [shareMeta, setShareMeta] = useState(null);
  const [passcode, setPasscode] = useState('');
  const [previewBlobUrl, setPreviewBlobUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const res = await fetch(`/api/public/share/${encodeURIComponent(token)}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Unable to load shared link.');
        if (active) setShareMeta(data.share);
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    return () => {
      if (previewBlobUrl) URL.revokeObjectURL(previewBlobUrl);
    };
  }, [previewBlobUrl]);

  function getHashKey() {
    const hash = window.location.hash || '';
    const match = hash.match(/e2ee=([A-Za-z0-9_-]+)/);
    return match ? match[1] : '';
  }

  async function handleAccess(mode) {
    setActionLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/public/share/${encodeURIComponent(token)}/access`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode, mode }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Access denied.');
      }

      let finalBlob;
      if (shareMeta?.e2eeEnabled) {
        const keyFragment = getHashKey();
        const iv = res.headers.get('X-E2EE-IV') || shareMeta.e2eeIv;
        if (!keyFragment || !iv) {
          throw new Error('Missing #e2ee decryption key fragment in the URL.');
        }
        const cipherBuf = await res.arrayBuffer();
        const plainBuf = await decryptFromE2EEShare(cipherBuf, iv, keyFragment);
        finalBlob = new Blob([plainBuf], {
          type: shareMeta.mimeType || 'application/octet-stream',
        });
      } else {
        finalBlob = await res.blob();
      }

      const blobUrl = URL.createObjectURL(finalBlob);

      if (mode === 'preview') {
        if (previewBlobUrl) URL.revokeObjectURL(previewBlobUrl);
        setPreviewBlobUrl(blobUrl);
      } else {
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = shareMeta?.originalFilename || 'shared-document';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
        setShareMeta((prev) =>
          prev ? { ...prev, downloadCount: prev.downloadCount + 1 } : prev
        );
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setActionLoading(false);
    }
  }

  return (
    <div className="min-h-screen vault-grid-bg px-4 py-8 sm:px-6 flex flex-col items-center justify-center">
      <div className="w-full max-w-4xl space-y-5">
        <div className="flex items-center justify-between">
          <div className="inline-flex items-center gap-2 text-cyan-300 text-sm font-semibold">
            <ShieldCheck className="h-5 w-5 text-cyan-400" />
            <span>SafeVault Encrypted Share</span>
          </div>
          <button
            type="button"
            onClick={onExitShare}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/70 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Open SafeVault</span>
          </button>
        </div>

        <div className="glass-panel rounded-3xl p-6 sm:p-8 space-y-6">
          {loading ? (
            <div className="py-12 text-center text-sm text-slate-400">
              Verifying cryptographic share token...
            </div>
          ) : !shareMeta ? (
            <div className="py-10 text-center space-y-3">
              <AlertTriangle className="h-10 w-10 text-rose-400 mx-auto" />
              <h2 className="text-lg font-semibold text-white">Share Link Unavailable</h2>
              <p className="text-sm text-slate-400 max-w-md mx-auto">{error}</p>
            </div>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5">
                <div className="flex items-start gap-3.5">
                  <div className="rounded-2xl bg-cyan-500/10 border border-cyan-400/25 p-3 text-cyan-300">
                    <FileText className="h-6 w-6" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs uppercase tracking-wider text-cyan-400 font-medium">
                        {shareMeta.category}
                      </span>
                      {shareMeta.e2eeEnabled && (
                        <span className="rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                          ZERO-KNOWLEDGE E2EE
                        </span>
                      )}
                    </div>
                    <h1 className="text-xl sm:text-2xl font-bold text-white mt-0.5">
                      {shareMeta.documentTitle}
                    </h1>
                    <p className="text-xs text-slate-400 mt-1">
                      Shared by <span className="text-slate-200">{shareMeta.ownerName}</span> •{' '}
                      {shareMeta.originalFilename} ({formatBytes(shareMeta.fileSize)})
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 text-xs">
                  {shareMeta.expiresAt && (
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-slate-300">
                      <Clock className="h-3.5 w-3.5 text-amber-400" />
                      Expires {formatDateTime(shareMeta.expiresAt)}
                    </span>
                  )}
                  {shareMeta.maxDownloads !== null && (
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-slate-300">
                      Downloads: {shareMeta.downloadCount} / {shareMeta.maxDownloads}
                    </span>
                  )}
                </div>
              </div>

              {error && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
                  {error}
                </div>
              )}

              {shareMeta.requiresPasscode && (
                <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-2">
                  <label className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-slate-300">
                    <Lock className="h-3.5 w-3.5 text-cyan-400" />
                    <span>Passcode Required to Unlock</span>
                  </label>
                  <input
                    type="password"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Enter share passcode"
                    className="w-full sm:max-w-sm rounded-xl border border-slate-700 bg-slate-950/80 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                </div>
              )}

              <div className="flex flex-wrap gap-3">
                {shareMeta.allowPreview && (
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => handleAccess('preview')}
                    className="inline-flex items-center gap-2 rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-5 py-2.5 text-sm font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50"
                  >
                    <Eye className="h-4 w-4" />
                    <span>{actionLoading ? 'Decrypting...' : 'Preview Document'}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => handleAccess('download')}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:brightness-110 disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  <span>Secure Download</span>
                </button>
              </div>

              {previewBlobUrl && (
                <div className="rounded-2xl border border-slate-800 bg-slate-950 overflow-hidden">
                  {shareMeta.mimeType === 'application/pdf' ? (
                    <iframe
                      title={shareMeta.documentTitle}
                      src={previewBlobUrl}
                      className="w-full h-[65vh] bg-white"
                    />
                  ) : shareMeta.mimeType?.startsWith('image/') ? (
                    <img
                      src={previewBlobUrl}
                      alt={shareMeta.documentTitle}
                      className="max-h-[65vh] mx-auto object-contain p-4"
                    />
                  ) : (
                    <div className="p-8 text-center text-sm text-slate-300">
                      Preview unlocked. Use Secure Download or open{' '}
                      <a
                        href={previewBlobUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-cyan-400 underline"
                      >
                        in a new tab
                      </a>
                      .
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
