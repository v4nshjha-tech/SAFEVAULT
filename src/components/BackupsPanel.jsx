import React, { useState } from 'react';
import {
  HardDriveDownload,
  RefreshCw,
  Download,
  RotateCcw,
  Trash2,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { apiRequest, formatBytes, formatDateTime, getBackupDownloadUrl } from '../lib/api';

export default function BackupsPanel({ backups, settings, onRefresh }) {
  const [running, setRunning] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [restoringId, setRestoringId] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function handleRunBackup() {
    setRunning(true);
    setError('');
    setNotice('');
    try {
      await apiRequest('/api/backups/run', { method: 'POST' });
      setNotice('Encrypted ZIP backup snapshot created and verified.');
      await onRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setRunning(false);
    }
  }

  async function handleUpdateSettings(patch) {
    setSavingSettings(true);
    setError('');
    try {
      await apiRequest('/api/backups/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await onRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleRestore(backupId) {
    setRestoringId(backupId);
    setError('');
    setNotice('');
    try {
      const res = await apiRequest(`/api/backups/${backupId}/restore`, { method: 'POST' });
      setNotice(
        `Restore complete: ${res.restoredCount} missing document(s) recovered out of ${res.totalInBackup} archived.`
      );
      await onRefresh(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setRestoringId('');
    }
  }

  async function handleDelete(backupId) {
    setError('');
    try {
      await apiRequest(`/api/backups/${backupId}`, { method: 'DELETE' });
      await onRefresh();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="space-y-6">
      <div className="glass-card rounded-3xl p-5 sm:p-7 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800 pb-5">
          <div className="flex items-start gap-3.5">
            <div className="rounded-2xl border border-cyan-400/30 bg-cyan-500/15 p-3 text-cyan-300">
              <HardDriveDownload className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-white">
                Automatic Document Backup Engine
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 mt-1">
                Automated background snapshots package all encrypted documents and metadata manifests
                into AES-256-GCM sealed ZIP archives.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleRunBackup}
            disabled={running}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:brightness-110 disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`h-4 w-4 ${running ? 'animate-spin' : ''}`} />
            <span>{running ? 'Creating Snapshot...' : 'Run Backup Now'}</span>
          </button>
        </div>

        {notice && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-wider text-slate-400">Auto-Backup</p>
              <p className="text-sm font-semibold text-white mt-0.5">
                {settings.autoBackupEnabled ? 'Active Schedule' : 'Paused'}
              </p>
            </div>
            <button
              type="button"
              disabled={savingSettings}
              onClick={() =>
                handleUpdateSettings({ autoBackupEnabled: !settings.autoBackupEnabled })
              }
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                settings.autoBackupEnabled
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                  : 'bg-slate-800 text-slate-300 border border-slate-700'
              }`}
            >
              {settings.autoBackupEnabled ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
            <label className="block text-xs uppercase tracking-wider text-slate-400 mb-1.5">
              Snapshot Cadence
            </label>
            <select
              disabled={savingSettings}
              value={settings.autoBackupIntervalHours || 24}
              onChange={(e) =>
                handleUpdateSettings({ autoBackupIntervalHours: Number(e.target.value) })
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
            >
              <option value={1}>Every 1 hour</option>
              <option value={6}>Every 6 hours</option>
              <option value={24}>Every 24 hours</option>
              <option value={168}>Every 7 days</option>
            </select>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
            <p className="text-xs uppercase tracking-wider text-slate-400">Last Snapshot</p>
            <p className="text-sm font-semibold text-cyan-200 mt-1.5 flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-cyan-400" />
              <span>{formatDateTime(settings.lastBackupAt)}</span>
            </p>
          </div>
        </div>
      </div>

      {/* Snapshot Archive List */}
      <div className="glass-card rounded-3xl p-5 sm:p-6 space-y-4">
        <h3 className="text-base font-bold text-white">Encrypted Backup Snapshots</h3>

        {backups.length === 0 ? (
          <p className="text-sm text-slate-400 py-6 text-center">
            No snapshots created yet. Click &ldquo;Run Backup Now&rdquo; to generate your first
            archive.
          </p>
        ) : (
          <div className="space-y-3">
            {backups.map((b) => (
              <div
                key={b.id}
                className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase ${
                        b.triggerType === 'auto'
                          ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-400/30'
                          : 'bg-indigo-500/15 text-indigo-300 border border-indigo-400/30'
                      }`}
                    >
                      {b.triggerType}
                    </span>
                    <span className="text-sm font-semibold text-white">
                      {b.docCount} document(s) • {formatBytes(b.totalBytes)}
                    </span>
                    <span className="text-xs text-slate-400">{formatDateTime(b.createdAt)}</span>
                  </div>
                  <p className="font-mono text-[11px] text-slate-500 truncate">
                    SHA-256: {b.checksum}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <a
                    href={getBackupDownloadUrl(b.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-400/50"
                  >
                    <Download className="h-3.5 w-3.5 text-cyan-400" />
                    <span>ZIP</span>
                  </a>
                  <button
                    type="button"
                    disabled={restoringId === b.id}
                    onClick={() => handleRestore(b.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{restoringId === b.id ? 'Restoring...' : 'Restore Missing'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(b.id)}
                    className="rounded-xl border border-slate-800 bg-slate-900 p-2 text-slate-400 hover:text-rose-300"
                    title="Delete backup"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
