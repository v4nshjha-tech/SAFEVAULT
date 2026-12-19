import zlib from 'node:zlib';
import { CATEGORIES } from './db.mjs';

function extractTextTokensFromPdfChunk(chunkText) {
  const parts = [];
  // Match literal PDF text strings inside (...) followed by Tj or inside [...] TJ
  const stringRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*(?:Tj|'|")/g;
  let match;
  while ((match = stringRegex.exec(chunkText)) !== null) {
    const cleaned = match[1]
      .replace(/\\n/g, ' ')
      .replace(/\\r/g, ' ')
      .replace(/\\t/g, ' ')
      .replace(/\\\(/g, '(')
      .replace(/\\\)/g, ')')
      .replace(/\\\\/g, '\\')
      .trim();
    if (cleaned) parts.push(cleaned);
  }

  // Also capture TJ array strings
  const tjRegex = /\[(.*?)\]\s*TJ/gs;
  while ((match = tjRegex.exec(chunkText)) !== null) {
    const inner = match[1];
    const subRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
    let sub;
    let row = '';
    while ((sub = subRegex.exec(inner)) !== null) {
      row += sub[1].replace(/\\\(/g, '(').replace(/\\\)/g, ')').replace(/\\\\/g, '\\');
    }
    if (row.trim()) parts.push(row.trim());
  }
  return parts;
}

export function extractTextFromBuffer(buffer, mimeType = '', filename = '') {
  if (!buffer || buffer.length === 0) return '';

  const isText =
    mimeType.startsWith('text/') ||
    mimeType === 'application/json' ||
    /\.(txt|md|csv|json|log)$/i.test(filename);

  if (isText) {
    return buffer.toString('utf8').replace(/\s+/g, ' ').trim().slice(0, 15000);
  }

  const isPdf = mimeType === 'application/pdf' || /\.pdf$/i.test(filename);
  if (!isPdf) return '';

  const raw = buffer.toString('latin1');
  if (!raw.startsWith('%PDF')) return '';

  const collected = [];
  // Extract direct uncompressed text operators
  collected.push(...extractTextTokensFromPdfChunk(raw));

  // Extract FlateDecode streams if present
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let m;
  while ((m = streamRegex.exec(raw)) !== null) {
    const streamStr = m[1];
    const streamBuf = Buffer.from(streamStr, 'latin1');
    try {
      const inflated = zlib.inflateSync(streamBuf).toString('latin1');
      collected.push(...extractTextTokensFromPdfChunk(inflated));
    } catch {
      // Not FlateDecode or partial stream; ignore
    }
  }

  const unique = [];
  const seen = new Set();
  for (const item of collected) {
    const norm = item.replace(/\s+/g, ' ').trim();
    if (norm.length < 2 || seen.has(norm)) continue;
    seen.add(norm);
    unique.push(norm);
  }
  return unique.join('\n').slice(0, 15000);
}

const CATEGORY_KEYWORDS = {
  'Identity & Passports': ['passport', 'visa', 'driver', 'license', 'national id', 'aadhaar', 'ssn', 'birth certificate', 'biometric', 'citizenship'],
  'Financial & Tax': ['tax', 'irs', 'return', 'income', 'bank', 'statement', 'invoice', 'salary', 'audit', 'investment', 'fiscal'],
  'Insurance & Health': ['insurance', 'policy', 'health', 'medical', 'dental', 'hospital', 'coverage', 'claim', 'life', 'premium'],
  'Legal & Property': ['lease', 'deed', 'agreement', 'contract', 'property', 'landlord', 'escrow', 'legal', 'court', 'notary', 'nda'],
  'Education & Career': ['certificate', 'degree', 'diploma', 'transcript', 'resume', 'credential', 'university', 'certification', 'architect'],
  'Digital Keys & Warranties': ['warranty', 'serial', 'recovery', 'key', 'license key', 'receipt', 'device', 'hardware', 'backup code'],
};

export function suggestCategoryAndTags({ title = '', filename = '', text = '' }) {
  const haystack = `${title} ${filename} ${text}`.toLowerCase();
  let bestCategory = CATEGORIES[0];
  let bestScore = 0;

  for (const [cat, words] of Object.entries(CATEGORY_KEYWORDS)) {
    let score = 0;
    for (const w of words) {
      if (haystack.includes(w)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestCategory = cat;
    }
  }

  const tagCandidates = [
    'passport', 'tax', 'insurance', 'medical', 'lease', 'property', 'certificate',
    'credential', 'warranty', 'legal', 'verified', 'urgent', 'travel', 'policy', 'signed',
  ];
  const tags = tagCandidates.filter((t) => haystack.includes(t)).slice(0, 5);
  if (tags.length === 0 && filename.toLowerCase().endsWith('.pdf')) {
    tags.push('pdf', 'vault');
  }

  // Detect ISO date (YYYY-MM-DD) for expiry suggestion
  const dateMatches = haystack.match(/\b(202[5-9]|203[0-9])-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/g) || [];
  const detectedExpiry = dateMatches.length > 0 ? dateMatches[dateMatches.length - 1] : null;

  return {
    suggestedCategory: bestCategory,
    confidence: bestScore >= 2 ? 'high' : bestScore === 1 ? 'medium' : 'baseline',
    suggestedTags: tags,
    detectedExpiry,
  };
}

export function analyzeDocumentIntelligence({ doc, text }) {
  const combined = `${doc.title}\n${doc.notes || ''}\n${text || ''}`;
  const lines = combined
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 3 && !l.startsWith('##'));

  // Extract key IDs, numbers, and dates
  const ids = combined.match(/\b[A-Z]{2,6}(?:-[A-Z]{2,6})?-\d{4,}[A-Z0-9-]*\b/g) || [];
  const amounts = combined.match(/\$[\d,]+(?:\.\d{2})?/g) || [];
  const dates = combined.match(/\b20\d{2}-\d{2}-\d{2}\b/g) || [];

  const insights = [];
  if (ids.length > 0) insights.push(`Reference ID(s): ${[...new Set(ids)].slice(0, 3).join(', ')}`);
  if (amounts.length > 0) insights.push(`Financial Figure(s): ${[...new Set(amounts)].slice(0, 3).join(', ')}`);
  if (dates.length > 0) insights.push(`Detected Date(s): ${[...new Set(dates)].slice(0, 3).join(', ')}`);
  if (doc.expiryDate) {
    if (doc.expiryStatus === 'expired') {
      insights.push(`URGENT: Document expired ${Math.abs(doc.daysRemaining)} day(s) ago (${doc.expiryDate}).`);
    } else if (doc.expiryStatus === 'expiring_soon') {
      insights.push(`Action Needed: Expires in ${doc.daysRemaining} day(s) on ${doc.expiryDate}.`);
    } else {
      insights.push(`Validity Status: Active until ${doc.expiryDate} (${doc.daysRemaining} days left).`);
    }
  }

  const classification = suggestCategoryAndTags({
    title: doc.title,
    filename: doc.originalFilename,
    text,
  });

  const summaryLines = lines.slice(0, 4).join(' • ');
  const summary =
    summaryLines.length > 0
      ? summaryLines.slice(0, 360)
      : `Encrypted ${doc.category} file (${doc.originalFilename}) sealed with AES-256-GCM.`;

  const recommendations = [];
  if (doc.expiryStatus === 'expired' || doc.expiryStatus === 'expiring_soon') {
    recommendations.push('Upload an updated renewal copy and adjust the expiry date.');
  }
  if (!doc.tags || doc.tags.length === 0) {
    recommendations.push(`Add smart tags: ${classification.suggestedTags.join(', ')}`);
  }
  recommendations.push('Use E2EE Passcode Share Links when sending externally.');

  return {
    documentId: doc.id,
    title: doc.title,
    summary,
    insights,
    classification,
    recommendations,
    extractedWordCount: text ? text.split(/\s+/).filter(Boolean).length : 0,
  };
}

export function answerVaultQuestion({ question, user, documents, alerts, sessions }) {
  const q = String(question || '').trim().toLowerCase();
  const citedDocs = [];
  const actions = [];

  if (!q) {
    return {
      answer: 'Ask me anything about your vault documents, upcoming expirations, security posture, or suspicious logins.',
      citedDocuments: [],
      suggestedActions: [],
    };
  }

  // 1. Security / suspicious logins / devices / 2FA / biometric queries
  if (
    /\b(security|suspicious|login|alert|device|session|2fa|biometric|fingerprint|passkey|hack|breach|safe)\b/.test(q)
  ) {
    const unackedAlerts = alerts.filter((a) => !a.acknowledged);
    const activeSessions = sessions.filter((s) => !s.is_revoked);
    const parts = [
      `Security Posture for ${user.fullName}:`,
      `• Two-Factor Auth (TOTP): ${user.totpEnabled ? 'Enabled' : 'Not enabled (recommended in Security Center)'}`,
      `• Active Logged-In Devices: ${activeSessions.length} session(s)`,
      `• Suspicious Login Alerts: ${unackedAlerts.length} unacknowledged alert(s)`,
    ];
    if (unackedAlerts.length > 0) {
      const latest = unackedAlerts[0];
      parts.push(`• Latest Alert: ${latest.suspicious_reason} from ${latest.device_name} (${latest.ip_address}).`);
    }
    actions.push({ label: 'Open Security & Devices', tab: 'security' });
    return {
      answer: parts.join('\n'),
      citedDocuments: [],
      suggestedActions: actions,
    };
  }

  // 2. Expiry / renewal queries
  if (/\b(expir|renew|deadline|due|soon|urgent|valid|alert)\b/.test(q)) {
    const expired = documents.filter((d) => d.expiryStatus === 'expired');
    const soon = documents.filter((d) => d.expiryStatus === 'expiring_soon');
    const tracked = [...expired, ...soon];

    if (tracked.length === 0) {
      return {
        answer: 'Great news — none of your tracked documents are currently expired or inside their renewal reminder window.',
        citedDocuments: [],
        suggestedActions: [{ label: 'Open Expiry Radar', tab: 'reminders' }],
      };
    }

    const lines = [`Found ${tracked.length} document(s) requiring attention:`];
    for (const d of tracked) {
      citedDocs.push(d);
      const statusText =
        d.expiryStatus === 'expired'
          ? `EXPIRED ${Math.abs(d.daysRemaining)} day(s) ago (${d.expiryDate})`
          : `expires in ${d.daysRemaining} day(s) (${d.expiryDate})`;
      lines.push(`• ${d.title} [${d.category}] — ${statusText}`);
    }
    actions.push({ label: 'Open Expiry Radar', tab: 'reminders' });
    return {
      answer: lines.join('\n'),
      citedDocuments: citedDocs,
      suggestedActions: actions,
    };
  }

  // 3. Specific document search / summarization
  const tokens = q
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !['the', 'and', 'for', 'what', 'which', 'show', 'find', 'summarize', 'summary', 'about', 'documents', 'document', 'have'].includes(w));

  const scored = documents
    .map((doc) => {
      const hay = `${doc.title} ${doc.originalFilename} ${doc.category} ${doc.notes || ''} ${(doc.tags || []).join(' ')} ${doc.extractedText || ''}`.toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (hay.includes(tok)) score += 1;
      }
      return { doc, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  if (scored.length > 0) {
    const lines = [`I found ${scored.length} matching vault document(s):`];
    for (const { doc } of scored) {
      citedDocs.push(doc);
      const analysis = analyzeDocumentIntelligence({ doc, text: doc.extractedText || '' });
      lines.push(`\n📄 ${doc.title} (${doc.category})`);
      lines.push(`   Summary: ${analysis.summary}`);
      if (analysis.insights.length > 0) {
        lines.push(`   Key Data: ${analysis.insights.join(' | ')}`);
      }
    }
    return {
      answer: lines.join('\n'),
      citedDocuments: citedDocs,
      suggestedActions: [],
    };
  }

  // 4. General Vault Overview fallback
  const expiredCount = documents.filter((d) => d.expiryStatus === 'expired').length;
  const soonCount = documents.filter((d) => d.expiryStatus === 'expiring_soon').length;
  return {
    answer: [
      `Your SafeVault currently secures ${documents.length} AES-256-GCM encrypted document(s).`,
      `• Urgent Expirations: ${expiredCount} expired, ${soonCount} expiring soon.`,
      `• Security: ${user.totpEnabled ? '2FA Active' : '2FA Off'}, ${sessions.filter((s) => !s.is_revoked).length} active device session(s).`,
      `Try asking: "Which documents expire soon?", "Summarize my passport", "Summarize my insurance policy", or "Check suspicious login alerts".`,
    ].join('\n'),
    citedDocuments: documents.slice(0, 3),
    suggestedActions: [{ label: 'Browse All Documents', tab: 'vault' }],
  };
}
