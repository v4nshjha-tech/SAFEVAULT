import React, { useState } from 'react';
import {
  Bot,
  Sparkles,
  Send,
  FileSearch,
  Eye,
  ShieldCheck,
  Lightbulb,
  ArrowRight,
} from 'lucide-react';
import { apiRequest } from '../lib/api';

const QUICK_PROMPTS = [
  'Which documents expire soon?',
  'Check suspicious login alerts',
  'Summarize my health insurance policy',
  'Summarize my passport',
];

export default function AIAssistantPanel({ documents, onPreviewDoc, onNavigateTab }) {
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: 'I am SafeVault AI — your private vault intelligence assistant. Ask me to summarize documents, find upcoming expirations, inspect reference IDs, or audit security alerts.',
      citedDocuments: [],
      suggestedActions: [],
    },
  ]);
  const [input, setInput] = useState('');
  const [asking, setAsking] = useState(false);

  const [selectedDocId, setSelectedDocId] = useState(documents[0]?.id || '');
  const [analysis, setAnalysis] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);

  async function askQuestion(questionText) {
    const q = (questionText ?? input).trim();
    if (!q || asking) return;
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    if (!questionText) setInput('');
    setAsking(true);
    try {
      const res = await apiRequest('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({ question: q }),
      });
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.answer,
          citedDocuments: res.citedDocuments || [],
          suggestedActions: res.suggestedActions || [],
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: `Error: ${err.message}`, citedDocuments: [], suggestedActions: [] },
      ]);
    } finally {
      setAsking(false);
    }
  }

  async function runDocAnalysis(docId) {
    if (!docId) return;
    setSelectedDocId(docId);
    setAnalyzing(true);
    try {
      const res = await apiRequest(`/api/ai/analyze/${encodeURIComponent(docId)}`);
      setAnalysis(res.analysis);
    } catch {
      setAnalysis(null);
    } finally {
      setAnalyzing(false);
    }
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      {/* Left: AI Vault Chat */}
      <div className="xl:col-span-7 glass-card rounded-3xl p-5 sm:p-6 flex flex-col h-[70vh] min-h-[480px]">
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-4 mb-4">
          <div className="flex items-center gap-3">
            <div className="rounded-2xl border border-cyan-400/30 bg-cyan-500/15 p-2.5 text-cyan-300">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                <span>Vault AI Document Assistant</span>
                <span className="rounded-full bg-cyan-500/15 border border-cyan-400/30 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">
                  LOCAL PRIVACY ENGINE
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Searches decrypted PDF text, expiry radar, and security logs without leaving your server.
              </p>
            </div>
          </div>
        </div>

        {/* Quick Prompt Chips */}
        <div className="flex flex-wrap gap-2 mb-4">
          {QUICK_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => askQuestion(prompt)}
              className="rounded-full border border-slate-700 bg-slate-900/90 px-3 py-1.5 text-xs text-cyan-200 hover:border-cyan-400/50 hover:bg-cyan-500/10 transition-colors"
            >
              {prompt}
            </button>
          ))}
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto space-y-3 pr-1">
          {messages.map((msg, i) => (
            <div
              key={i}
              className={`rounded-2xl p-4 text-xs sm:text-sm leading-relaxed ${
                msg.role === 'user'
                  ? 'ml-auto max-w-[85%] bg-cyan-500/20 border border-cyan-400/30 text-white'
                  : 'mr-auto max-w-[95%] bg-slate-950/75 border border-slate-800 text-slate-200'
              }`}
            >
              <p className="whitespace-pre-line">{msg.text}</p>

              {msg.citedDocuments?.length > 0 && (
                <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex flex-wrap gap-2">
                  {msg.citedDocuments.map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => onPreviewDoc(doc)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Preview: {doc.title}</span>
                    </button>
                  ))}
                </div>
              )}

              {msg.suggestedActions?.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {msg.suggestedActions.map((act) => (
                    <button
                      key={act.tab}
                      type="button"
                      onClick={() => onNavigateTab(act.tab)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
                    >
                      <span>{act.label}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
          {asking && (
            <div className="rounded-2xl bg-slate-950/75 border border-slate-800 p-4 text-xs text-cyan-300 animate-pulse">
              Analyzing encrypted vault index...
            </div>
          )}
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            askQuestion();
          }}
          className="mt-4 flex gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about expirations, policy numbers, tax filings, or suspicious logins..."
            className="flex-1 rounded-xl border border-slate-700 bg-slate-950/80 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={asking || !input.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:brightness-110 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            <span className="hidden sm:inline">Ask</span>
          </button>
        </form>
      </div>

      {/* Right: Deep Document Intelligence Analyzer */}
      <div className="xl:col-span-5 glass-card rounded-3xl p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
          <div className="rounded-2xl border border-indigo-400/30 bg-indigo-500/15 p-2.5 text-indigo-300">
            <FileSearch className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-bold text-white">Document Intelligence Scan</h3>
            <p className="text-xs text-slate-400">
              Extract summaries, reference IDs, smart tags &amp; recommendations
            </p>
          </div>
        </div>

        {documents.length === 0 ? (
          <p className="text-sm text-slate-400 py-8 text-center">
            Upload a document first to run AI extraction and summarization.
          </p>
        ) : (
          <>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <select
                value={selectedDocId}
                onChange={(e) => setSelectedDocId(e.target.value)}
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
              >
                {documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={analyzing || !selectedDocId}
                onClick={() => runDocAnalysis(selectedDocId)}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50 shrink-0"
              >
                <Sparkles className="h-4 w-4" />
                <span>{analyzing ? 'Scanning...' : 'Analyze File'}</span>
              </button>
            </div>

            {analysis ? (
              <div className="space-y-4">
                <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 space-y-2">
                  <p className="text-[11px] uppercase tracking-wider text-cyan-400 font-semibold">
                    Executive Summary ({analysis.extractedWordCount} extracted words)
                  </p>
                  <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                    {analysis.summary}
                  </p>
                </div>

                {analysis.insights?.length > 0 && (
                  <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 space-y-2">
                    <p className="text-[11px] uppercase tracking-wider text-emerald-400 font-semibold flex items-center gap-1.5">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>Extracted Key Entities</span>
                    </p>
                    <ul className="space-y-1.5 text-xs text-slate-300">
                      {analysis.insights.map((ins, idx) => (
                        <li key={idx}>• {ins}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 space-y-2">
                  <p className="text-[11px] uppercase tracking-wider text-amber-300 font-semibold flex items-center gap-1.5">
                    <Lightbulb className="h-3.5 w-3.5" />
                    <span>Smart Recommendations</span>
                  </p>
                  <ul className="space-y-1.5 text-xs text-slate-300">
                    {analysis.recommendations.map((rec, idx) => (
                      <li key={idx}>• {rec}</li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-400">
                Select any stored document above and click <strong>Analyze File</strong> to inspect
                extracted reference numbers, dates, summary, and security suggestions.
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
