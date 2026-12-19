import React, { useRef, useState } from 'react';
import { UploadCloud, X, FileCheck, Shield, Sparkles } from 'lucide-react';
import { apiRequest, formatBytes } from '../lib/api';

export default function UploadModal({ categories, onClose, onUploaded }) {
  const fileInputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(categories[0] || 'Identity & Passports');
  const [expiryDate, setExpiryDate] = useState('');
  const [reminderDays, setReminderDays] = useState(30);
  const [tags, setTags] = useState('');
  const [notes, setNotes] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [aiSuggesting, setAiSuggesting] = useState(false);
  const [aiNote, setAiNote] = useState('');
  const [error, setError] = useState('');

  async function pickFile(chosen) {
    if (!chosen) return;
    setFile(chosen);
    const derivedTitle = chosen.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
    if (!title) {
      setTitle(derivedTitle);
    }
    setAiSuggesting(true);
    setAiNote('');
    try {
      const form = new FormData();
      form.append('file', chosen);
      form.append('title', title || derivedTitle);
      const res = await apiRequest('/api/ai/suggest-metadata', {
        method: 'POST',
        body: form,
      });
      if (res.suggestedCategory && categories.includes(res.suggestedCategory)) {
        setCategory(res.suggestedCategory);
      }
      if (res.suggestedTags?.length > 0 && !tags) {
        setTags(res.suggestedTags.join(', '));
      }
      if (res.detectedExpiry && !expiryDate) {
        setExpiryDate(res.detectedExpiry);
      }
      setAiNote(
        `Vault AI auto-classified into "${res.suggestedCategory}" (${res.confidence} match)${
          res.detectedExpiry ? ` and detected expiry ${res.detectedExpiry}` : ''
        }.`
      );
    } catch {
      // ignore suggestion failure
    } finally {
      setAiSuggesting(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!file) {
      setError('Please choose a document file to encrypt and store.');
      return;
    }
    setUploading(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('title', title.trim() || file.name);
      formData.append('category', category);
      if (expiryDate) formData.append('expiryDate', expiryDate);
      formData.append('reminderDays', String(reminderDays));
      formData.append('tags', tags);
      formData.append('notes', notes);

      const res = await apiRequest('/api/documents', {
        method: 'POST',
        body: formData,
      });
      onUploaded(res.document);
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-3 sm:p-5 overflow-y-auto">
      <div className="glass-panel w-full max-w-xl rounded-3xl p-5 sm:p-7 shadow-2xl my-auto">
        <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-5">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-cyan-500/15 border border-cyan-400/30 p-2.5 text-cyan-300">
              <UploadCloud className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">Encrypt &amp; Store Document</h2>
              <p className="text-xs text-slate-400">
                Encrypted with AES-256-GCM + AI smart classification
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

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              if (e.dataTransfer.files?.[0]) pickFile(e.dataTransfer.files[0]);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`cursor-pointer rounded-2xl border-2 border-dashed p-5 text-center transition-all ${
              dragActive
                ? 'border-cyan-400 bg-cyan-500/10'
                : file
                  ? 'border-emerald-400/50 bg-emerald-500/5'
                  : 'border-slate-700 bg-slate-950/60 hover:border-cyan-400/50'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.doc,.docx,.csv,.json"
              onChange={(e) => pickFile(e.target.files?.[0])}
            />
            {file ? (
              <div className="flex items-center justify-center gap-3 text-left">
                <FileCheck className="h-8 w-8 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{file.name}</p>
                  <p className="text-xs text-slate-400">
                    {formatBytes(file.size)} • Tap to replace file
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <UploadCloud className="h-8 w-8 text-cyan-400 mx-auto" />
                <p className="text-sm font-medium text-slate-200">
                  Drop a file here or tap to browse
                </p>
                <p className="text-xs text-slate-500">
                  PDF, PNG, JPG, TXT, JSON, DOCX up to 25 MB
                </p>
              </div>
            )}
          </div>

          {(aiSuggesting || aiNote) && (
            <div className="rounded-xl border border-indigo-400/30 bg-indigo-500/10 px-3.5 py-2.5 text-xs text-indigo-200 flex items-center gap-2">
              <Sparkles className={`h-4 w-4 text-indigo-300 shrink-0 ${aiSuggesting ? 'animate-spin' : ''}`} />
              <span>{aiSuggesting ? 'Vault AI scanning document metadata...' : aiNote}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                Document Title
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Passport Renewal 2027"
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                Expiry Date (Optional)
              </label>
              <input
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                Reminder Lead Time
              </label>
              <select
                value={reminderDays}
                onChange={(e) => setReminderDays(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
              >
                <option value={7}>7 days before</option>
                <option value={14}>14 days before</option>
                <option value={30}>30 days before</option>
                <option value={60}>60 days before</option>
                <option value={90}>90 days before</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                Tags (comma separated)
              </label>
              <input
                type="text"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="passport, urgent, id"
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                Encrypted Notes
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Policy reference, renewal portal details, or custody notes..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2">
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-slate-400">
              <Shield className="h-3.5 w-3.5 text-emerald-400" />
              SHA-256 + AES-256-GCM sealed
            </span>
            <div className="flex gap-2.5 ml-auto w-full sm:w-auto">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 sm:flex-initial rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploading}
                className="flex-1 sm:flex-initial rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:brightness-110 disabled:opacity-50"
              >
                {uploading ? 'Encrypting...' : 'Store in Vault'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
