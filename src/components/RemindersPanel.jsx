import React from 'react';
import { BellRing, AlertTriangle, Clock, Eye, Pencil, CheckCircle2 } from 'lucide-react';
import { formatDateOnly } from '../lib/api';

export default function RemindersPanel({ reminders, onPreview, onEdit }) {
  return (
    <div className="glass-card rounded-3xl p-5 sm:p-7 space-y-5">
      <div className="flex items-start gap-3.5 border-b border-slate-800 pb-5">
        <div className="rounded-2xl border border-amber-400/30 bg-amber-500/15 p-3 text-amber-300">
          <BellRing className="h-6 w-6" />
        </div>
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-white">Expiry Date Radar</h2>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Documents that have already expired or entered their configured renewal reminder window.
          </p>
        </div>
      </div>

      {reminders.length === 0 ? (
        <div className="py-12 text-center space-y-2">
          <CheckCircle2 className="h-10 w-10 text-emerald-400 mx-auto" />
          <p className="text-sm font-semibold text-white">All clear — no urgent expirations</p>
          <p className="text-xs text-slate-400">
            Every tracked document is outside its reminder threshold.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {reminders.map((doc) => {
            const isExpired = doc.expiryStatus === 'expired';
            return (
              <div
                key={doc.id}
                className={`rounded-2xl border p-4 sm:p-5 flex flex-col justify-between gap-4 ${
                  isExpired
                    ? 'border-rose-500/40 bg-rose-500/10'
                    : 'border-amber-500/40 bg-amber-500/10'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        isExpired
                          ? 'bg-rose-500/25 text-rose-200'
                          : 'bg-amber-500/25 text-amber-200'
                      }`}
                    >
                      {isExpired ? (
                        <AlertTriangle className="h-3.5 w-3.5" />
                      ) : (
                        <Clock className="h-3.5 w-3.5" />
                      )}
                      {isExpired
                        ? `Expired ${Math.abs(doc.daysRemaining)} day(s) ago`
                        : doc.daysRemaining === 0
                          ? 'Expires today'
                          : `Expires in ${doc.daysRemaining} day(s)`}
                    </span>
                    <span className="text-xs text-slate-300">{formatDateOnly(doc.expiryDate)}</span>
                  </div>

                  <h3 className="text-base font-bold text-white">{doc.title}</h3>
                  <p className="text-xs text-slate-300">
                    {doc.category} • Reminder set at {doc.reminderDays} days before expiry
                  </p>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => onPreview(doc)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-950/70 border border-slate-700 px-3 py-2 text-xs font-medium text-white hover:border-cyan-400/50"
                  >
                    <Eye className="h-3.5 w-3.5 text-cyan-400" />
                    <span>Preview</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onEdit(doc)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-950/70 border border-slate-700 px-3 py-2 text-xs font-medium text-white hover:border-cyan-400/50"
                  >
                    <Pencil className="h-3.5 w-3.5 text-amber-300" />
                    <span>Update Date</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
