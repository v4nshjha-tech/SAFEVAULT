import React, { useState } from 'react';
import {
  ShieldCheck,
  Lock,
  KeyRound,
  ArrowRight,
  Sparkles,
  FileCheck2,
  Clock,
  Fingerprint,
  Smartphone,
  Eye,
  EyeOff,
} from 'lucide-react';
import { startAuthentication } from '@simplewebauthn/browser';
import { apiRequest, setStoredToken } from '../lib/api';

export default function AuthPortal({ onAuthenticated }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register' | '2fa'
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [seedStarter, setSeedStarter] = useState(true);
  const [challengeToken, setChallengeToken] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleLogin(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      if (res.requires2fa) {
        setChallengeToken(res.challengeToken);
        setMode('2fa');
      } else {
        setStoredToken(res.token);
        onAuthenticated(res.user, res.suspiciousAlert);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleBiometricLogin() {
    if (!email.trim()) {
      setError('Enter your Vault Email above first, then tap Fingerprint / Face ID.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const { options, challengeId } = await apiRequest('/api/auth/webauthn/login/options', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      const assertion = await startAuthentication({ optionsJSON: options });
      const res = await apiRequest('/api/auth/webauthn/login/verify', {
        method: 'POST',
        body: JSON.stringify({ challengeId, response: assertion }),
      });
      setStoredToken(res.token);
      onAuthenticated(res.user, res.suspiciousAlert);
    } catch (err) {
      setError(err.message || 'Biometric verification was cancelled or failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ email, fullName, password, seedStarter }),
      });
      setStoredToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleVerify2fa(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest('/api/auth/verify-2fa', {
        method: 'POST',
        body: JSON.stringify({ challengeToken, code: totpCode }),
      });
      setStoredToken(res.token);
      onAuthenticated(res.user, res.suspiciousAlert);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleDemoAccess() {
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest('/api/auth/demo-login', { method: 'POST' });
      setStoredToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const featureCards = [
    {
      icon: Fingerprint,
      title: 'Biometric Passkeys + 2FA',
      desc: 'Fingerprint, Face ID & Windows Hello login plus TOTP authenticator codes.',
    },
    {
      icon: Lock,
      title: 'Zero-Knowledge E2EE Sharing',
      desc: 'Browser-side AES-GCM encryption keeps share decryption keys out of server logs.',
    },
    {
      icon: Clock,
      title: 'Auto-Timeout & Device Radar',
      desc: 'Inactivity auto-lock, suspicious login alerts & per-device session revocation.',
    },
    {
      icon: Sparkles,
      title: 'Vault AI Document Assistant',
      desc: 'Auto-classify uploads, extract key IDs & ask natural-language vault questions.',
    },
  ];

  return (
    <div className="min-h-screen vault-grid-bg flex flex-col justify-center px-4 py-8 sm:px-6 lg:px-10">
      <div className="mx-auto w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left Hero Column */}
        <div className="lg:col-span-7 space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-3.5 py-1.5 text-xs font-medium text-cyan-300">
            <ShieldCheck className="h-4 w-4 text-cyan-400" />
            <span>ZERO-TRUST PERSONAL DOCUMENT VAULT</span>
          </div>

          <div className="space-y-3">
            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-white leading-tight">
              Safe<span className="text-cyan-400">Vault</span>
              <span className="block text-xl sm:text-2xl font-medium text-slate-300 mt-2">
                Encrypted Digital Document Command Center
              </span>
            </h1>
            <p className="text-sm sm:text-base text-slate-400 max-w-xl leading-relaxed">
              Protect passports, tax filings, medical policies, and deeds with AES-256-GCM storage,
              biometric passkeys, TOTP 2FA, E2EE sharing, suspicious login radar, device management,
              automated backups, and an AI Document Assistant.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
            {featureCards.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="glass-card rounded-2xl p-4 flex items-start gap-3.5 transition-colors"
                >
                  <div className="rounded-xl bg-cyan-500/10 border border-cyan-400/20 p-2.5 text-cyan-300 shrink-0">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">{item.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Auth Panel */}
        <div className="lg:col-span-5">
          <div className="glass-panel rounded-3xl p-6 sm:p-8 shadow-2xl shadow-cyan-950/30">
            {mode !== '2fa' ? (
              <>
                <div className="flex rounded-xl bg-slate-900/90 p-1 border border-slate-800 mb-6">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError('');
                    }}
                    className={`flex-1 rounded-lg py-2 text-sm font-medium transition-all ${
                      mode === 'login'
                        ? 'bg-cyan-500 text-slate-950 shadow-sm'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setError('');
                    }}
                    className={`flex-1 rounded-lg py-2 text-sm font-medium transition-all ${
                      mode === 'register'
                        ? 'bg-cyan-500 text-slate-950 shadow-sm'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Create Vault
                  </button>
                </div>

                {error && (
                  <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs sm:text-sm text-rose-200">
                    {error}
                  </div>
                )}

                {mode === 'login' ? (
                  <form onSubmit={handleLogin} className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                        Vault Email
                      </label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@domain.com"
                        className="w-full rounded-xl border border-slate-700/80 bg-slate-950/70 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                        Master Password
                      </label>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="••••••••••••"
                          className="w-full rounded-xl border border-slate-700/80 bg-slate-950/70 px-4 py-2.5 pr-10 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                          aria-label="Toggle password visibility"
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 py-3 text-sm font-semibold text-slate-950 hover:brightness-110 transition-all disabled:opacity-50"
                    >
                      <span>{loading ? 'Unlocking Vault...' : 'Unlock Vault'}</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={handleBiometricLogin}
                      disabled={loading}
                      className="w-full flex items-center justify-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/10 py-2.5 px-4 text-sm font-medium text-emerald-200 hover:bg-emerald-500/20 transition-all disabled:opacity-50"
                    >
                      <Fingerprint className="h-4 w-4 text-emerald-300" />
                      <span>Unlock with Fingerprint / Face ID</span>
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleRegister} className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                        Full Name
                      </label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Alex Mercer"
                        className="w-full rounded-xl border border-slate-700/80 bg-slate-950/70 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                        Email Address
                      </label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@domain.com"
                        className="w-full rounded-xl border border-slate-700/80 bg-slate-950/70 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                        Master Password (min 8 chars)
                      </label>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={8}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Create strong master password"
                          className="w-full rounded-xl border border-slate-700/80 bg-slate-950/70 px-4 py-2.5 pr-10 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                          aria-label="Toggle password visibility"
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    <label className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-900/50 p-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={seedStarter}
                        onChange={(e) => setSeedStarter(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-600 accent-cyan-400"
                      />
                      <span className="text-xs text-slate-300 leading-relaxed">
                        Include starter sample PDF documents (Passport, Policy, Tax, Lease) so I can
                        explore PDF preview, AI assistant, reminders &amp; backups right away.
                      </span>
                    </label>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 py-3 text-sm font-semibold text-slate-950 hover:brightness-110 transition-all disabled:opacity-50"
                    >
                      <span>{loading ? 'Provisioning Vault...' : 'Create Encrypted Vault'}</span>
                      <FileCheck2 className="h-4 w-4" />
                    </button>
                  </form>
                )}

                <div className="my-5 flex items-center gap-3">
                  <div className="h-px flex-1 bg-slate-800" />
                  <span className="text-[11px] uppercase tracking-widest text-slate-500">
                    Instant Sandbox
                  </span>
                  <div className="h-px flex-1 bg-slate-800" />
                </div>

                <button
                  type="button"
                  onClick={handleDemoAccess}
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2 rounded-xl border border-cyan-400/30 bg-cyan-500/10 py-2.5 px-4 text-sm font-medium text-cyan-200 hover:bg-cyan-500/20 transition-all disabled:opacity-50"
                >
                  <Smartphone className="h-4 w-4 text-cyan-400" />
                  <span>Launch Pre-Loaded Demo Vault</span>
                </button>
              </>
            ) : (
              <form onSubmit={handleVerify2fa} className="space-y-5">
                <div className="flex items-center gap-3">
                  <div className="rounded-xl bg-cyan-500/15 border border-cyan-400/30 p-3 text-cyan-300">
                    <KeyRound className="h-6 w-6" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-white">Two-Factor Verification</h2>
                    <p className="text-xs text-slate-400">
                      Enter the 6-digit code from your authenticator app or a recovery code.
                    </p>
                  </div>
                </div>

                {error && (
                  <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs sm:text-sm text-rose-200">
                    {error}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                    Authenticator / Recovery Code
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    placeholder="123456 or XXXX-XXXX"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-4 py-3 text-center font-mono text-lg tracking-widest text-white placeholder-slate-600 focus:border-cyan-400 focus:outline-none"
                  />
                </div>

                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setTotpCode('');
                      setError('');
                    }}
                    className="flex-1 rounded-xl border border-slate-700 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-[2] rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 py-2.5 text-sm font-semibold text-slate-950 hover:brightness-110 disabled:opacity-50"
                  >
                    {loading ? 'Verifying...' : 'Verify & Unlock'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
