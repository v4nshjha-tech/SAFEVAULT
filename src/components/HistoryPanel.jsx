import React, { useState } from 'react';
import { History, Download, Eye, Share2, Search } from 'lucide-react';
import { formatDateTime } from '../lib/api';

export default function HistoryPanel({ history }) {
  const [filterAction, setFilterAction] = useState('all');
  const [query, setQuery] = useState('');

  const filtered = history.filter((item) => {
    if (filterAction !== 'all' && item.action !== filterAction) return false;
    if (query.trim()) {
      const q = query.toLowerCase();
      return (
        item.documentTitle.toLowerCase().includes(q) ||
        item.actorLabel.toLowerCase().includes(q) ||
        item.originalFilename.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const actionMeta = {
    download: {
      label: 'Vault Download',
      icon: Download,
      badge: 'bg-cyan-500/15 text-cyan-300 border-cyan-400/30',
    },
    preview: {
      label: 'PDF/File Preview',
      icon: Eye,
      badge: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/30',
    },
    share_download: {
      label: 'Shared Download',
      icon: Share2,
      badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
    },
    share_preview: {
      label: 'Shared Preview',
      icon: Eye,
      badge: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
    },
  };

  return (
    <div className="glass-card rounded-3xl p-5 sm:p-7 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div className="flex items-start gap-3.5">
          <div className="rounded-2xl border border-cyan-400/30 bg-cyan-500/15 p-3 text-cyan-300">
            <History className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-white">
              Download &amp; Access Audit History
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              Immutable telemetry of every decryption, inline preview, and shared link download.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative">
            <Search className="h-4 w-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter history..."
              className="w-full sm:w-48 rounded-xl border border-slate-700 bg-slate-950/80 pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>
          <select
            value={filterAction}
            onChange={(e) => setFilterAction(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
          >
            <option value="all">All Events</option>
            <option value="download">Vault Downloads</option>
            <option value="preview">Vault Previews</option>
            <option value="share_download">Shared Downloads</option>
            <option value="share_preview">Shared Previews</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="py-12 text-center text-sm text-slate-400">
          No download or preview events recorded matching this filter.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((item) => {
            const meta = actionMeta[item.action] || actionMeta.download;
            const Icon = meta.icon;
            return (
              <div
                key={item.id}
                className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className={`rounded-xl border p-2 shrink-0 ${meta.badge}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-semibold text-white truncate">
                        {item.documentTitle}
                      </p>
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase ${meta.badge}`}
                      >
                        {meta.label}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1 truncate">
                      Actor: <span className="text-slate-200">{item.actorLabel}</span> •{' '}
                      {item.originalFilename}
                    </p>
                  </div>
                </div>

                <div className="text-left sm:text-right shrink-0">
                  <p className="text-xs font-medium text-slate-200">
                    {formatDateTime(item.createdAt)}
                  </p>
                  <p className="font-mono text-[11px] text-slate-500 mt-0.5">
                    IP {item.ipAddress}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
