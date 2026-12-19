import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ShieldCheck,
  FolderLock,
  BellRing,
  Share2,
  History,
  HardDriveDownload,
  Bot,
  ShieldAlert,
  UploadCloud,
  Search,
  Star,
  Eye,
  Download,
  Trash2,
  Pencil,
  Menu,
  X,
  LogOut,
  FileText,
  Image as ImageIcon,
  LayoutGrid,
  List,
  AlertTriangle,
  Clock,
  CheckCircle2,
} from 'lucide-react';
import {
  apiRequest,
  formatBytes,
  formatDateOnly,
  getDocumentContentUrl,
  getStoredToken,
  setStoredToken,
} from './lib/api';
import AuthPortal from './components/AuthPortal';
import PublicShareView from './components/PublicShareView';
import UploadModal from './components/UploadModal';
import PreviewModal from './components/PreviewModal';
import ShareModal from './components/ShareModal';
import EditDocModal from './components/EditDocModal';
import RemindersPanel from './components/RemindersPanel';
import SharesPanel from './components/SharesPanel';
import HistoryPanel from './components/HistoryPanel';
import BackupsPanel from './components/BackupsPanel';
import Security2FAPanel from './components/Security2FAPanel';
import AIAssistantPanel from './components/AIAssistantPanel';

const DEFAULT_CATEGORIES = [
  'Identity & Passports',
  'Financial & Tax',
  'Insurance & Health',
  'Legal & Property',
  'Education & Career',
  'Digital Keys & Warranties',
];

export default function App() {
  const [shareToken, setShareToken] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('share') || '';
  });

  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState(null);
  const [activeTab, setActiveTab] = useState('vault');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [categories, setCategories] = useState(DEFAULT_CATEGORIES);
  const [documents, setDocuments] = useState([]);
  const [summary, setSummary] = useState({
    totalDocs: 0,
    totalBytes: 0,
    expiredCount: 0,
    expiringSoonCount: 0,
    starredCount: 0,
    categoryCounts: {},
  });
  const [reminders, setReminders] = useState([]);
  const [shares, setShares] = useState([]);
  const [history, setHistory] = useState([]);
  const [backups, setBackups] = useState([]);
  const [backupSettings, setBackupSettings] = useState({
    autoBackupEnabled: true,
    autoBackupIntervalHours: 24,
    lastBackupAt: null,
  });
  const [securityData, setSecurityData] = useState({
    sessionTimeoutMinutes: 15,
    sessions: [],
    loginActivity: [],
    webauthnCredentials: [],
    unacknowledgedAlerts: [],
  });

  // Inactivity timeout state
  const lastActivityRef = useRef(Date.now());
  const [idleCountdownSec, setIdleCountdownSec] = useState(null);
  const [lockNotice, setLockNotice] = useState('');

  // Filters & view state
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [expiryFilter, setExpiryFilter] = useState('all');
  const [onlyStarred, setOnlyStarred] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState('grid');

  // Modals
  const [showUpload, setShowUpload] = useState(false);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [shareDoc, setShareDoc] = useState(null);
  const [editDoc, setEditDoc] = useState(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState('');

  const loadVaultData = useCallback(async () => {
    const [catRes, docsRes, remRes, shareRes, histRes, bakRes, secRes] = await Promise.all([
      apiRequest('/api/categories'),
      apiRequest('/api/documents'),
      apiRequest('/api/documents/reminders'),
      apiRequest('/api/shares'),
      apiRequest('/api/history'),
      apiRequest('/api/backups'),
      apiRequest('/api/security/overview'),
    ]);
    setCategories(catRes.categories || DEFAULT_CATEGORIES);
    setDocuments(docsRes.documents || []);
    setSummary(docsRes.summary || {});
    setReminders(remRes.reminders || []);
    setShares(shareRes.shares || []);
    setHistory(histRes.history || []);
    setBackups(bakRes.backups || []);
    setBackupSettings(bakRes.settings || {});
    setSecurityData(secRes || {});
  }, []);

  const refreshSecurityOnly = useCallback(async () => {
    const secRes = await apiRequest('/api/security/overview');
    setSecurityData(secRes || {});
  }, []);

  const handleLogout = useCallback(async (reason = '') => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore if already expired
    }
    setStoredToken(null);
    setUser(null);
    setDocuments([]);
    setIdleCountdownSec(null);
    setActiveTab('vault');
    if (reason) setLockNotice(reason);
  }, []);

  useEffect(() => {
    if (shareToken) {
      setBooting(false);
      return;
    }
    const token = getStoredToken();
    if (!token) {
      setBooting(false);
      return;
    }
    apiRequest('/api/auth/me')
      .then(async (res) => {
        setUser(res.user);
        await loadVaultData();
      })
      .catch(() => {
        setStoredToken(null);
        setUser(null);
      })
      .finally(() => setBooting(false));
  }, [shareToken, loadVaultData]);

  // Automatic Inactivity Session Timeout Tracker
  useEffect(() => {
    if (!user) return;
    const timeoutMin = user.sessionTimeoutMinutes ?? 15;
    if (!timeoutMin || timeoutMin <= 0) {
      setIdleCountdownSec(null);
      return;
    }

    const markActive = () => {
      lastActivityRef.current = Date.now();
      setIdleCountdownSec((prev) => (prev !== null ? null : prev));
    };

    const events = ['mousemove', 'keydown', 'touchstart', 'scroll', 'click'];
    events.forEach((ev) => window.addEventListener(ev, markActive, { passive: true }));

    const timer = setInterval(() => {
      const elapsedMs = Date.now() - lastActivityRef.current;
      const limitMs = timeoutMin * 60 * 1000;
      const remainingSec = Math.ceil((limitMs - elapsedMs) / 1000);
      if (remainingSec <= 0) {
        handleLogout(`Vault automatically locked after ${timeoutMin} minutes of inactivity.`);
      } else if (remainingSec <= 60) {
        setIdleCountdownSec(remainingSec);
      } else {
        setIdleCountdownSec(null);
      }
    }, 1000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, markActive));
      clearInterval(timer);
    };
  }, [user, handleLogout]);

  async function handleAuthenticated(authUser) {
    setLockNotice('');
    lastActivityRef.current = Date.now();
    setUser(authUser);
    await loadVaultData();
  }

  async function handleToggleStar(doc) {
    const res = await apiRequest(`/api/documents/${doc.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isStarred: !doc.isStarred }),
    });
    setDocuments((prev) => prev.map((d) => (d.id === doc.id ? res.document : d)));
    if (previewDoc?.id === doc.id) setPreviewDoc(res.document);
    await loadVaultData();
  }

  async function handleDeleteDoc(docId) {
    await apiRequest(`/api/documents/${docId}`, { method: 'DELETE' });
    setDeleteConfirmId('');
    if (previewDoc?.id === docId) setPreviewDoc(null);
    await loadVaultData();
  }

  const filteredDocs = useMemo(() => {
    return documents.filter((d) => {
      if (selectedCategory !== 'All' && d.category !== selectedCategory) return false;
      if (onlyStarred && !d.isStarred) return false;
      if (expiryFilter !== 'all' && d.expiryStatus !== expiryFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const hit =
          d.title.toLowerCase().includes(q) ||
          d.originalFilename.toLowerCase().includes(q) ||
          d.category.toLowerCase().includes(q) ||
          (d.notes || '').toLowerCase().includes(q) ||
          (d.tags || []).some((t) => t.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }, [documents, selectedCategory, onlyStarred, expiryFilter, searchQuery]);

  if (shareToken) {
    return (
      <PublicShareView
        token={shareToken}
        onExitShare={() => {
          const url = new URL(window.location.href);
          url.searchParams.delete('share');
          url.hash = '';
          window.history.replaceState({}, '', url.toString());
          setShareToken('');
        }}
      />
    );
  }

  if (booting) {
    return (
      <div className="min-h-screen vault-grid-bg flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-cyan-300">
          <ShieldCheck className="h-10 w-10 animate-pulse" />
          <p className="text-sm font-medium tracking-wide">Decrypting SafeVault Session...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div>
        {lockNotice && (
          <div className="bg-amber-500/15 border-b border-amber-400/30 px-4 py-2.5 text-center text-xs sm:text-sm text-amber-200">
            {lockNotice}
          </div>
        )}
        <AuthPortal onAuthenticated={handleAuthenticated} />
      </div>
    );
  }

  const urgentCount = (summary.expiredCount || 0) + (summary.expiringSoonCount || 0);
  const suspiciousCount = (securityData?.unacknowledgedAlerts || []).length;

  const navItems = [
    { id: 'vault', label: 'Document Vault', icon: FolderLock, badge: summary.totalDocs || 0 },
    { id: 'ai', label: 'Vault AI Assistant', icon: Bot, badge: 'AI', badgeTone: 'cyan' },
    {
      id: 'reminders',
      label: 'Expiry Radar',
      icon: BellRing,
      badge: urgentCount > 0 ? urgentCount : null,
      badgeTone: 'amber',
    },
    {
      id: 'shares',
      label: 'Shared Links',
      icon: Share2,
      badge: shares.filter((s) => !s.revoked).length || null,
    },
    { id: 'history', label: 'Download History', icon: History },
    { id: 'backups', label: 'Auto Backup', icon: HardDriveDownload },
    {
      id: 'security',
      label: 'Security & Devices',
      icon: ShieldAlert,
      badge: suspiciousCount > 0 ? `${suspiciousCount}!` : user.totpEnabled ? '2FA' : null,
      badgeTone: suspiciousCount > 0 ? 'rose' : user.totpEnabled ? 'emerald' : 'slate',
    },
  ];

  function renderExpiryPill(doc) {
    if (doc.expiryStatus === 'expired') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 border border-rose-500/40 px-2.5 py-0.5 text-[11px] font-semibold text-rose-200">
          <AlertTriangle className="h-3 w-3" />
          Expired {Math.abs(doc.daysRemaining)}d ago
        </span>
      );
    }
    if (doc.expiryStatus === 'expiring_soon') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 border border-amber-500/40 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200">
          <Clock className="h-3 w-3" />
          {doc.daysRemaining === 0 ? 'Expires today' : `Expires in ${doc.daysRemaining}d`}
        </span>
      );
    }
    if (doc.expiryStatus === 'valid') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
          <CheckCircle2 className="h-3 w-3" />
          Valid ({formatDateOnly(doc.expiryDate)})
        </span>
      );
    }
    return (
      <span className="inline-flex items-center rounded-full bg-slate-800/80 border border-slate-700 px-2.5 py-0.5 text-[11px] text-slate-400">
        No expiry
      </span>
    );
  }

  return (
    <div className="min-h-screen vault-grid-bg flex flex-col lg:flex-row">
      {/* Mobile Drawer Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/75 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-72 glass-panel border-r border-slate-800/80 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-5 py-5 border-b border-slate-800/80">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 p-2 text-slate-950 shadow-lg shadow-cyan-500/20">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <span className="text-lg font-bold tracking-tight text-white">
                Safe<span className="text-cyan-400">Vault</span>
              </span>
              <p className="text-[10px] uppercase tracking-widest text-slate-400">
                AES-256-GCM Node
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-lg p-1.5 text-slate-400 hover:text-white lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4">
          <button
            type="button"
            onClick={() => {
              setShowUpload(true);
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-400 to-blue-500 py-3 px-4 text-sm font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 hover:brightness-110 transition-all"
          >
            <UploadCloud className="h-4 w-4" />
            <span>Upload Document</span>
          </button>
        </div>

        <nav className="flex-1 px-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all ${
                  active
                    ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-400/30'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/60 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className={`h-4 w-4 ${active ? 'text-cyan-400' : 'text-slate-400'}`} />
                  <span>{item.label}</span>
                </span>
                {item.badge !== null && item.badge !== undefined && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      item.badgeTone === 'amber'
                        ? 'bg-amber-500/20 text-amber-300'
                        : item.badgeTone === 'rose'
                          ? 'bg-rose-500/25 text-rose-200'
                          : item.badgeTone === 'emerald'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : item.badgeTone === 'cyan'
                              ? 'bg-cyan-500/20 text-cyan-300'
                              : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* User Footer */}
        <div className="p-4 border-t border-slate-800/80 space-y-3">
          <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Encrypted Storage</span>
              <span className="text-cyan-300 font-semibold">
                {formatBytes(summary.totalBytes || 0)}
              </span>
            </div>
            <div className="mt-2 h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 to-blue-500 rounded-full"
                style={{
                  width: `${Math.min(100, Math.max(6, ((summary.totalBytes || 0) / (50 * 1024 * 1024)) * 100))}%`,
                }}
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">{user.fullName}</p>
              <p className="text-xs text-slate-400 truncate">{user.email}</p>
            </div>
            <button
              type="button"
              onClick={() => handleLogout()}
              className="rounded-xl border border-slate-700 bg-slate-900 p-2 text-slate-400 hover:text-rose-300 hover:border-rose-400/40"
              title="Lock Vault & Sign Out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col pb-20 lg:pb-6">
        {/* Top Header */}
        <header className="sticky top-0 z-30 bg-[#070d19]/95 backdrop-blur-xl border-b border-slate-800/90 px-4 py-3.5 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-xl border border-slate-700 bg-slate-900 p-2 text-slate-300 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-xl font-bold text-white truncate">
                {navItems.find((n) => n.id === activeTab)?.label || 'SafeVault'}
              </h1>
              <p className="hidden sm:block text-xs text-slate-400">
                Zero-Trust Encrypted Workspace •{' '}
                {user.totpEnabled ? '2FA Protected' : '2FA Available'} •{' '}
                {(user.sessionTimeoutMinutes ?? 15) > 0
                  ? `Auto-Lock ${user.sessionTimeoutMinutes}m`
                  : 'Auto-Lock Off'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {suspiciousCount > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('security')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
              >
                <ShieldAlert className="h-3.5 w-3.5 text-rose-300" />
                <span className="hidden sm:inline">{suspiciousCount} Security Alert(s)</span>
                <span className="sm:hidden">{suspiciousCount}</span>
              </button>
            )}
            {urgentCount > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('reminders')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
              >
                <BellRing className="h-3.5 w-3.5 text-amber-300" />
                <span className="hidden sm:inline">{urgentCount} Expiry Alert(s)</span>
                <span className="sm:hidden">{urgentCount}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowUpload(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-400 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:brightness-110 lg:hidden"
            >
              <UploadCloud className="h-4 w-4" />
              <span>Upload</span>
            </button>
          </div>
        </header>

        {/* Idle Auto-Lock Warning Banner */}
        {idleCountdownSec !== null && (
          <div className="bg-amber-500/15 border-b border-amber-400/40 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs sm:text-sm text-amber-200 font-medium">
              Inactivity detected: SafeVault will auto-lock in {idleCountdownSec}s.
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  lastActivityRef.current = Date.now();
                  setIdleCountdownSec(null);
                }}
                className="rounded-lg bg-amber-400 px-3 py-1 text-xs font-semibold text-slate-950"
              >
                Stay Signed In
              </button>
              <button
                type="button"
                onClick={() => handleLogout('Vault locked manually.')}
                className="rounded-lg border border-amber-400/40 px-3 py-1 text-xs font-medium text-amber-200"
              >
                Lock Now
              </button>
            </div>
          </div>
        )}

        {/* Main Workspace Body */}
        <main className="flex-1 px-4 py-5 sm:px-6 lg:px-8 max-w-7xl w-full mx-auto space-y-6">
          {activeTab === 'vault' && (
            <>
              {/* Suspicious Login Banner */}
              {suspiciousCount > 0 && (
                <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <ShieldAlert className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-bold text-rose-200">
                        Suspicious Login Activity Detected ({suspiciousCount})
                      </p>
                      <p className="text-xs text-rose-200/80 mt-0.5">
                        {securityData.unacknowledgedAlerts[0]?.suspiciousReason}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('security')}
                    className="rounded-xl bg-rose-500 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-400 shrink-0"
                  >
                    Review Devices &amp; Alerts
                  </button>
                </div>
              )}

              {/* Telemetry KPIs */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="glass-card rounded-2xl p-4">
                  <p className="text-xs text-slate-400">Stored Documents</p>
                  <p className="text-2xl font-bold text-white mt-1">{summary.totalDocs || 0}</p>
                  <p className="text-[11px] text-cyan-300 mt-1">
                    {formatBytes(summary.totalBytes || 0)} encrypted
                  </p>
                </div>
                <div className="glass-card rounded-2xl p-4">
                  <p className="text-xs text-slate-400">Expiring / Expired</p>
                  <p className="text-2xl font-bold text-amber-300 mt-1">{urgentCount}</p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    {summary.expiredCount || 0} expired • {summary.expiringSoonCount || 0} soon
                  </p>
                </div>
                <div className="glass-card rounded-2xl p-4">
                  <p className="text-xs text-slate-400">Active Devices</p>
                  <p className="text-2xl font-bold text-white mt-1">
                    {(securityData?.sessions || []).length || 1}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    {(securityData?.webauthnCredentials || []).length} biometric passkey(s)
                  </p>
                </div>
                <div className="glass-card rounded-2xl p-4">
                  <p className="text-xs text-slate-400">Vault Protection</p>
                  <p className="text-2xl font-bold text-emerald-300 mt-1">
                    {user.totpEnabled ? '2FA + AES' : 'AES-256'}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    {backups.length} backup snapshot(s)
                  </p>
                </div>
              </div>

              {/* Search & Filter Toolbar */}
              <div className="glass-card rounded-2xl p-4 space-y-3.5">
                <div className="flex flex-col md:flex-row gap-3">
                  <div className="relative flex-1">
                    <Search className="h-4 w-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search documents by title, filename, tags, or notes..."
                      className="w-full rounded-xl border border-slate-700 bg-slate-950/80 pl-10 pr-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={expiryFilter}
                      onChange={(e) => setExpiryFilter(e.target.value)}
                      className="rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2.5 text-xs font-medium text-white focus:border-cyan-400 focus:outline-none"
                    >
                      <option value="all">All Expiry States</option>
                      <option value="expiring_soon">Expiring Soon</option>
                      <option value="expired">Expired</option>
                      <option value="valid">Valid</option>
                      <option value="no_expiry">No Expiry</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => setOnlyStarred((v) => !v)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-medium transition-colors ${
                        onlyStarred
                          ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                          : 'border-slate-700 bg-slate-950/80 text-slate-300 hover:text-white'
                      }`}
                    >
                      <Star className="h-3.5 w-3.5" fill={onlyStarred ? 'currentColor' : 'none'} />
                      <span>Starred</span>
                    </button>

                    <div className="flex rounded-xl border border-slate-700 bg-slate-950/80 p-0.5">
                      <button
                        type="button"
                        onClick={() => setViewMode('grid')}
                        className={`rounded-lg p-2 ${
                          viewMode === 'grid'
                            ? 'bg-cyan-500 text-slate-950'
                            : 'text-slate-400 hover:text-white'
                        }`}
                        aria-label="Grid view"
                      >
                        <LayoutGrid className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('list')}
                        className={`rounded-lg p-2 ${
                          viewMode === 'list'
                            ? 'bg-cyan-500 text-slate-950'
                            : 'text-slate-400 hover:text-white'
                        }`}
                        aria-label="List view"
                      >
                        <List className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Category Chips */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('All')}
                    className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all ${
                      selectedCategory === 'All'
                        ? 'bg-cyan-400 text-slate-950 font-semibold'
                        : 'bg-slate-900 border border-slate-700 text-slate-300 hover:border-cyan-400/40'
                    }`}
                  >
                    All ({summary.totalDocs || 0})
                  </button>
                  {categories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all ${
                        selectedCategory === cat
                          ? 'bg-cyan-400 text-slate-950 font-semibold'
                          : 'bg-slate-900 border border-slate-700 text-slate-300 hover:border-cyan-400/40'
                      }`}
                    >
                      {cat} ({summary.categoryCounts?.[cat] || 0})
                    </button>
                  ))}
                </div>
              </div>

              {/* Document Grid / List */}
              {filteredDocs.length === 0 ? (
                <div className="glass-card rounded-3xl p-12 text-center space-y-4">
                  <FolderLock className="h-12 w-12 text-slate-600 mx-auto" />
                  <div>
                    <h3 className="text-lg font-bold text-white">No documents match this view</h3>
                    <p className="text-sm text-slate-400 mt-1">
                      Upload a new encrypted document or clear your active search filters.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowUpload(true)}
                    className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 px-5 py-2.5 text-sm font-semibold text-slate-950"
                  >
                    <UploadCloud className="h-4 w-4" />
                    <span>Upload First Document</span>
                  </button>
                </div>
              ) : viewMode === 'grid' ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {filteredDocs.map((doc) => {
                    const isImage = doc.mimeType?.startsWith('image/');
                    return (
                      <div
                        key={doc.id}
                        className="glass-card rounded-2xl p-5 flex flex-col justify-between gap-4 transition-all"
                      >
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="rounded-xl bg-cyan-500/10 border border-cyan-400/25 p-2.5 text-cyan-300 shrink-0">
                                {isImage ? (
                                  <ImageIcon className="h-5 w-5" />
                                ) : (
                                  <FileText className="h-5 w-5" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <span className="text-[11px] font-medium text-cyan-400 block truncate">
                                  {doc.category}
                                </span>
                                <h3 className="text-sm sm:text-base font-bold text-white truncate">
                                  {doc.title}
                                </h3>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleToggleStar(doc)}
                              className={`p-1.5 rounded-lg transition-colors shrink-0 ${
                                doc.isStarred
                                  ? 'text-amber-300'
                                  : 'text-slate-500 hover:text-slate-200'
                              }`}
                              aria-label="Toggle star"
                            >
                              <Star
                                className="h-4 w-4"
                                fill={doc.isStarred ? 'currentColor' : 'none'}
                              />
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {renderExpiryPill(doc)}
                            <span className="text-[11px] text-slate-400 font-mono">
                              {formatBytes(doc.fileSize)}
                            </span>
                          </div>

                          {doc.notes && (
                            <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed">
                              {doc.notes}
                            </p>
                          )}

                          {doc.tags?.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {doc.tags.slice(0, 4).map((tag) => (
                                <span
                                  key={tag}
                                  className="rounded-md bg-slate-900 border border-slate-800 px-2 py-0.5 text-[10px] text-slate-300"
                                >
                                  #{tag}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setPreviewDoc(doc)}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-cyan-500/15 border border-cyan-400/30 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Preview</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setShareDoc(doc)}
                            className="rounded-xl border border-slate-700 bg-slate-900 p-2 text-slate-300 hover:border-cyan-400/50 hover:text-white"
                            title="Share link"
                          >
                            <Share2 className="h-4 w-4" />
                          </button>

                          <button
                            type="button"
                            onClick={() => setEditDoc(doc)}
                            className="rounded-xl border border-slate-700 bg-slate-900 p-2 text-slate-300 hover:border-cyan-400/50 hover:text-white"
                            title="Edit metadata"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>

                          <a
                            href={getDocumentContentUrl(doc.id, { disposition: 'attachment' })}
                            onClick={() => setTimeout(() => loadVaultData(), 700)}
                            className="rounded-xl border border-slate-700 bg-slate-900 p-2 text-slate-300 hover:border-cyan-400/50 hover:text-white"
                            title="Download decrypted file"
                          >
                            <Download className="h-4 w-4" />
                          </a>

                          {deleteConfirmId === doc.id ? (
                            <button
                              type="button"
                              onClick={() => handleDeleteDoc(doc.id)}
                              className="rounded-xl bg-rose-500 px-2.5 py-2 text-[11px] font-semibold text-white"
                            >
                              Confirm
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmId(doc.id)}
                              className="rounded-xl border border-slate-700 bg-slate-900 p-2 text-slate-400 hover:border-rose-400/50 hover:text-rose-300"
                              title="Delete document"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="glass-card rounded-2xl overflow-hidden divide-y divide-slate-800/80">
                  {filteredDocs.map((doc) => (
                    <div
                      key={doc.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-900/50"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="rounded-xl bg-cyan-500/10 border border-cyan-400/25 p-2 text-cyan-300 shrink-0">
                          <FileText className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-sm font-bold text-white truncate">{doc.title}</h3>
                            {renderExpiryPill(doc)}
                          </div>
                          <p className="text-xs text-slate-400 truncate mt-0.5">
                            {doc.category} • {doc.originalFilename} • {formatBytes(doc.fileSize)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setPreviewDoc(doc)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500/15 border border-cyan-400/30 px-3 py-1.5 text-xs font-semibold text-cyan-200"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Preview</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setShareDoc(doc)}
                          className="rounded-xl border border-slate-700 bg-slate-900 p-2 text-slate-300 hover:text-white"
                        >
                          <Share2 className="h-3.5 w-3.5" />
                        </button>
                        <a
                          href={getDocumentContentUrl(doc.id, { disposition: 'attachment' })}
                          onClick={() => setTimeout(() => loadVaultData(), 700)}
                          className="rounded-xl border border-slate-700 bg-slate-900 p-2 text-slate-300 hover:text-white"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {activeTab === 'ai' && (
            <AIAssistantPanel
              documents={documents}
              onPreviewDoc={(doc) => setPreviewDoc(doc)}
              onNavigateTab={(tab) => setActiveTab(tab)}
            />
          )}

          {activeTab === 'reminders' && (
            <RemindersPanel
              reminders={reminders}
              onPreview={(doc) => setPreviewDoc(doc)}
              onEdit={(doc) => setEditDoc(doc)}
            />
          )}

          {activeTab === 'shares' && <SharesPanel shares={shares} onRefresh={loadVaultData} />}

          {activeTab === 'history' && <HistoryPanel history={history} />}

          {activeTab === 'backups' && (
            <BackupsPanel
              backups={backups}
              settings={backupSettings}
              onRefresh={loadVaultData}
            />
          )}

          {activeTab === 'security' && (
            <Security2FAPanel
              user={user}
              securityData={securityData}
              onRefreshSecurity={refreshSecurityOnly}
              onUserUpdated={(updatedUser) => setUser(updatedUser)}
              onLoggedOutAll={() => handleLogout('All sessions were revoked.')}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav className="fixed bottom-0 inset-x-0 z-30 bg-[#070d19]/95 backdrop-blur-xl border-t border-slate-800/90 flex justify-around py-2 px-1 lg:hidden">
        {[
          { id: 'vault', label: 'Vault', icon: FolderLock },
          { id: 'ai', label: 'AI', icon: Bot },
          { id: 'reminders', label: 'Alerts', icon: BellRing },
          { id: 'backups', label: 'Backup', icon: HardDriveDownload },
          { id: 'security', label: 'Security', icon: ShieldAlert },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex flex-col items-center gap-0.5 rounded-xl px-2.5 py-1 text-[10px] font-medium ${
                active ? 'text-cyan-300' : 'text-slate-400'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Modals */}
      {showUpload && (
        <UploadModal
          categories={categories}
          onClose={() => setShowUpload(false)}
          onUploaded={async () => {
            setShowUpload(false);
            await loadVaultData();
          }}
        />
      )}

      {previewDoc && (
        <PreviewModal
          doc={previewDoc}
          onClose={() => setPreviewDoc(null)}
          onShare={(d) => setShareDoc(d)}
          onToggleStar={handleToggleStar}
          onAuditRefresh={loadVaultData}
        />
      )}

      {shareDoc && (
        <ShareModal
          doc={shareDoc}
          onClose={() => setShareDoc(null)}
          onCreated={async () => {
            await loadVaultData();
          }}
        />
      )}

      {editDoc && (
        <EditDocModal
          doc={editDoc}
          categories={categories}
          onClose={() => setEditDoc(null)}
          onSaved={async () => {
            setEditDoc(null);
            await loadVaultData();
          }}
        />
      )}
    </div>
  );
}
