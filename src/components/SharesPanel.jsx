import React, { useState } from 'react';
import { Share2, Copy, Check, Ban, Lock, ExternalLink, ShieldCheck } from 'lucide-react';
import { apiRequest, formatDateTime } from '../lib/api';

export default function SharesPanel({ shares, onRefresh }) {
  const [copiedId, setCopiedId] = useState('');
  const [revokingId, setRevokingId] = useState('');

  async function copyShare(share) {
    const url = `${window.location.origin}/?share=${share.token}`;
    await navigator.clipboard.writeText(url);
    setCopiedId(share.id);
    setTimeout(() => setCopiedId(''), 1800);
  }

  async function revokeShare(id) {
    setRevokingId(id);
    try {
      await apiRequest(`/api/shares/${id}`, { method: 'DELETE' });
      await onRefresh();
    } finally {
      setRevokingId('');
    }
  }

  return (
    <div className="glass-card rounded-3xl p-5 sm:p-7 space-y-5">
      <div className="flex items-start gap-3.5 border-b border-slate-800 pb-5">
        <div className="rounded-2xl border border-cyan-400/30 bg-cyan-500/15 p-3 text-cyan-300">
          <Share2 className="h-6 w-6" />
        </div>
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-white">Active &amp; Past Share Links</h2>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Control external access with End-to-End Encryption, time limits, download quotas,
            passcodes, and instant revocation.
          </p>
        </div>
      </div>

      {shares.length === 0 ? (
        <div className="py-12 text-center text-sm text-slate-400">
          No share links created yet. Click Share on any document to generate a secure link.
        </div>
      ) : (
        <div className="space-y-3">
          {shares.map((s) => {
            const isExpired = s.expiresAt && Date.now() > Date.parse(s.expiresAt);
            const limitReached = s.maxDownloads !== null && s.downloadCount >= s.maxDownloads;
            const inactive = s.revoked || isExpired || limitReached;
            const url = `${window.location.origin}/?share=${s.token}`;

            return (
              <div
                key={s.id}
                className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-bold text-white truncate">{s.label}</h3>
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        inactive
                          ? 'bg-slate-800 text-slate-400 border border-slate-700'
                          : 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                      }`}
                    >
                      {s.revoked
                        ? 'Revoked'
                        : isExpired
                          ? 'Expired'
                          : limitReached
                            ? 'Limit Reached'
                            : 'Active'}
                    </span>
                    {s.e2eeEnabled && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 border border-emerald-400/25 px-2 py-0.5 text-[10px] text-emerald-300">
                        <ShieldCheck className="h-3 w-3" /> E2EE
                      </span>
                    )}
                    {s.hasPasscode && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-cyan-500/10 border border-cyan-400/25 px-2 py-0.5 text-[10px] text-cyan-300">
                        <Lock className="h-3 w-3" /> Passcode
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-300 truncate">
                    Document: <span className="text-cyan-200">{s.documentTitle}</span> ({s.originalFilename})
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Downloads: {s.downloadCount}
                    {s.maxDownloads ? ` / ${s.maxDownloads}` : ' (unlimited)'} •{' '}
                    {s.expiresAt ? `Expires ${formatDateTime(s.expiresAt)}` : 'No expiry'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {!inactive && (
                    <>
                      {!s.e2eeEnabled && (
                        <>
                          <button
                            type="button"
                            onClick={() => copyShare(s)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-400/50"
                          >
                            {copiedId === s.id ? (
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="h-3.5 w-3.5 text-cyan-400" />
                            )}
                            <span>{copiedId === s.id ? 'Copied' : 'Copy Link'}</span>
                          </button>
                          <a
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-400/50"
                          >
                            <ExternalLink className="h-3.5 w-3.5 text-cyan-400" />
                            <span>Open</span>
                          </a>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={revokingId === s.id}
                        onClick={() => revokeShare(s.id)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        <span>Revoke</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
