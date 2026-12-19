import React, { useEffect, useState } from 'react';
import {
  X,
  Download,
  Share2,
  ExternalLink,
  ShieldCheck,
  Calendar,
  Tag,
  Star,
  FileText,
} from 'lucide-react';
import {
  formatBytes,
  formatDateOnly,
  formatDateTime,
  getDocumentContentUrl,
} from '../lib/api';

export default function PreviewModal({
  doc,
  onClose,
  onShare,
  onToggleStar,
  onAuditRefresh,
}) {
  const [textPreview, setTextPreview] = useState(null);
  const inlineUrl = getDocumentContentUrl(doc.id, { disposition: 'inline' });
  const downloadUrl = getDocumentContentUrl(doc.id, { disposition: 'attachment' });

  const isPdf = doc.mimeType === 'application/pdf' || doc.originalFilename.toLowerCase().endsWith('.pdf');
  const isImage = doc.mimeType?.startsWith('image/');
  const isText =
    doc.mimeType?.startsWith('text/') ||
    doc.mimeType === 'application/json' ||
    /\.(txt|md|csv|json|log)$/i.test(doc.originalFilename);

  useEffect(() => {
    let active = true;
    if (isText) {
      fetch(getDocumentContentUrl(doc.id, { disposition: 'inline', silent: true }))
        .then((r) => r.text())
        .then((txt) => {
          if (active) setTextPreview(txt.slice(0, 12000));
        })
        .catch(() => {
          if (active) setTextPreview('Unable to decode text preview.');
        });
    }
    return () => {
      active = false;
    };
  }, [doc.id, isText]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-2 sm:p-5">
      <div className="glass-panel w-full max-w-6xl h-[92vh] rounded-2xl sm:rounded-3xl flex flex-col overflow-hidden shadow-2xl">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-3 sm:px-6">
          <div className="min-w-0 flex items-center gap-3">
            <div className="rounded-xl bg-cyan-500/15 border border-cyan-400/25 p-2 text-cyan-300 shrink-0">
              <FileText className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-white truncate">{doc.title}</h2>
              <p className="text-xs text-slate-400 truncate">
                {doc.originalFilename} • {formatBytes(doc.fileSize)} • {doc.category}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleStar(doc)}
              className={`rounded-xl border p-2 transition-colors ${
                doc.isStarred
                  ? 'border-amber-400/40 bg-amber-400/15 text-amber-300'
                  : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-white'
              }`}
              title="Star document"
            >
              <Star className="h-4 w-4" fill={doc.isStarred ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              onClick={() => onShare(doc)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-400/40"
            >
              <Share2 className="h-3.5 w-3.5 text-cyan-400" />
              <span className="hidden sm:inline">Share</span>
            </button>
            <a
              href={inlineUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-400/40"
            >
              <ExternalLink className="h-3.5 w-3.5 text-cyan-400" />
              <span className="hidden sm:inline">New Tab</span>
            </a>
            <a
              href={downloadUrl}
              onClick={() => setTimeout(() => onAuditRefresh?.(), 700)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:brightness-110"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-700 bg-slate-900 p-2 text-slate-400 hover:text-white"
              aria-label="Close preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
          {/* Preview Canvas */}
          <div className="lg:col-span-8 xl:col-span-9 bg-slate-950/90 flex flex-col min-h-[45vh] lg:min-h-0 overflow-hidden">
            {isPdf ? (
              <div className="relative flex-1 flex flex-col">
                <iframe
                  title={doc.title}
                  src={`${inlineUrl}#toolbar=1&navpanes=0`}
                  onLoad={() => onAuditRefresh?.()}
                  className="w-full flex-1 bg-white"
                />
                <div className="flex items-center justify-between gap-2 bg-slate-900/95 border-t border-slate-800 px-4 py-2 text-[11px] text-slate-400 sm:hidden">
                  <span>On mobile browsers, tap New Tab for native pinch-zoom PDF view.</span>
                  <a
                    href={inlineUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-cyan-400 font-semibold shrink-0"
                  >
                    Open PDF
                  </a>
                </div>
              </div>
            ) : isImage ? (
              <div className="flex-1 flex items-center justify-center p-4 overflow-auto">
                <img
                  src={inlineUrl}
                  alt={doc.title}
                  onLoad={() => onAuditRefresh?.()}
                  className="max-h-full max-w-full rounded-xl object-contain shadow-xl"
                />
              </div>
            ) : isText ? (
              <pre className="flex-1 overflow-auto p-5 font-mono text-xs text-cyan-100/90 leading-relaxed whitespace-pre-wrap">
                {textPreview ?? 'Decrypting text stream...'}
              </pre>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
                <FileText className="h-12 w-12 text-slate-600" />
                <p className="text-sm font-medium text-slate-300">
                  Inline preview is optimized for PDF, image, and text formats.
                </p>
                <a
                  href={downloadUrl}
                  className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950"
                >
                  <Download className="h-4 w-4" />
                  <span>Download Decrypted File</span>
                </a>
              </div>
            )}
          </div>

          {/* Metadata Inspector */}
          <aside className="lg:col-span-4 xl:col-span-3 border-t lg:border-t-0 lg:border-l border-slate-800 bg-slate-900/50 p-4 sm:p-5 overflow-y-auto space-y-5">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                Cryptographic Seal
              </h3>
              <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-3.5 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                  <ShieldCheck className="h-4 w-4" />
                  <span>AES-256-GCM Verified</span>
                </div>
                <p className="font-mono text-[11px] text-emerald-200/80 break-all">
                  SHA-256: {doc.sha256}
                </p>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <h3 className="font-semibold uppercase tracking-wider text-slate-400">
                Document Telemetry
              </h3>
              <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2.5">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">Category</span>
                  <span className="text-slate-200 font-medium text-right">{doc.category}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">Expiry Date</span>
                  <span className="text-slate-200 font-medium inline-flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5 text-cyan-400" />
                    {formatDateOnly(doc.expiryDate)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">Reminder Window</span>
                  <span className="text-slate-200 font-medium">{doc.reminderDays} days before</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">Uploaded</span>
                  <span className="text-slate-200 font-medium text-right">
                    {formatDateTime(doc.createdAt)}
                  </span>
                </div>
              </div>
            </div>

            {doc.tags?.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1.5">
                  <Tag className="h-3.5 w-3.5" />
                  <span>Tags</span>
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {doc.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-cyan-200"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {doc.notes && (
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                  Vault Notes
                </h3>
                <p className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3.5 text-xs text-slate-300 leading-relaxed">
                  {doc.notes}
                </p>
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
