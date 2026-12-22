import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
} from 'lucide-react';
import type { AppUser, AuthStatus } from '../lib/authApi';
import { loginWithPassword, setupFirstCeo } from '../lib/authApi';
import completeSetupSql from '../../supabase/migrations/everpure_complete_setup.sql?raw';
import { BrandMark } from './BrandMark';

interface AuthGateProps {
  supabaseConfigured: boolean;
  authStatus: AuthStatus | null;
  statusError: string | null;
  onRetryStatus: () => void;
  onSignedIn: (user: AppUser) => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  supabaseConfigured,
  authStatus,
  statusError,
  onRetryStatus,
  onSignedIn,
}) => {
  const isSetupMode = authStatus !== null && !authStatus.initialized;

  const [fullName, setFullName] = useState('CEO / Owner');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(completeSetupSql);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDownloadSql = () => {
    const blob = new Blob([completeSetupSql], { type: 'text/sql;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'everpure_complete_setup.sql';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const normalizedUsername = username.trim().toLowerCase();
    if (!normalizedUsername) {
      setError('Enter your username.');
      return;
    }

    if (isSetupMode) {
      if (!/^[a-z0-9._-]{3,40}$/.test(normalizedUsername)) {
        setError('Username must be 3-40 characters (letters, numbers, dot, dash, underscore).');
        return;
      }
      if (password.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }

      setLoading(true);
      try {
        const res = await setupFirstCeo({
          fullName: fullName.trim() || 'CEO / Owner',
          username: normalizedUsername,
          password,
        });
        onSignedIn(res.user);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to create CEO account.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!password) {
      setError('Enter your password.');
      return;
    }

    setLoading(true);
    try {
      const res = await loginWithPassword({
        username: normalizedUsername,
        password,
      });
      onSignedIn(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F8F6] flex flex-col lg:flex-row">
      {/* Left Brand Panel */}
      <div className="bg-[#0E3B2E] text-white lg:w-[44%] p-8 sm:p-12 lg:p-16 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-3">
            <BrandMark className="h-10 w-10 shrink-0" inverted />
            <span className="font-display text-xl font-bold tracking-tight whitespace-nowrap">
              Everpure
            </span>
          </div>

          <h1
            className="mt-10 lg:mt-16 font-display text-3xl sm:text-4xl font-bold leading-tight tracking-tight"
            style={{ textWrap: 'balance' }}
          >
            Route control owned by the company, saved directly in Supabase.
          </h1>
          <p className="mt-4 max-w-md text-base text-white/80 leading-relaxed">
            Manage Islamabad and Rawalpindi customer locations, official stop sequences, vehicle
            capacities, and daily driver deliveries with zero local storage and zero Node.js server.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 gap-4 pt-8 border-t border-white/15 text-sm text-white/85">
          <div>
            <p className="font-medium text-white">Company-managed logins</p>
            <p className="mt-0.5 text-white/70">CEO creates accounts, sets passwords, and resets logins inside Employees.</p>
          </div>
          <div>
            <p className="font-medium text-white">Supabase-only storage</p>
            <p className="mt-0.5 text-white/70">All accounts, routes, customers, and deliveries save directly to Supabase.</p>
          </div>
          <div>
            <p className="font-medium text-white">Cloudflare Pages ready</p>
            <p className="mt-0.5 text-white/70">100% static build with zero Node.js backend required.</p>
          </div>
        </div>
      </div>

      {/* Right Panel */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md">
          {!supabaseConfigured ? (
            <div className="rounded-2xl border border-[#DCE4DE] bg-white p-7 sm:p-8 space-y-5">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0E3B2E] text-white">
                  <Database className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-xl font-bold text-[#10231C]">
                    Connect Supabase Database
                  </h2>
                  <p className="text-xs text-[#485B52]">
                    Local saving is disabled. Connect Supabase to use Everpure.
                  </p>
                </div>
              </div>

              <ol className="space-y-3 text-sm text-[#485B52]">
                <li>
                  <strong className="text-[#10231C]">1.</strong> Create a free Supabase project and open the <strong className="text-[#10231C]">SQL Editor</strong>.
                </li>
                <li>
                  <strong className="text-[#10231C]">2.</strong> Copy or download <span className="font-mono text-xs text-[#10231C]">everpure_complete_setup.sql</span> below and run it once.
                </li>
                <li>
                  <strong className="text-[#10231C]">3.</strong> Add these two public keys in Cloudflare Pages (or <span className="font-mono text-xs">.env</span>) and redeploy:
                  <pre className="mt-2 overflow-x-auto rounded-lg bg-[#0E3B2E] p-3 font-mono text-xs text-white">
{`VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_ANON_KEY`}
                  </pre>
                </li>
              </ol>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleCopySql}
                  className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] px-3 text-sm font-medium text-[#10231C]"
                >
                  {copiedSql ? <Check className="h-4 w-4 text-[#0D7A53]" /> : <Copy className="h-4 w-4" />}
                  <span>{copiedSql ? 'Copied SQL' : 'Copy One SQL'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSql}
                  className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] px-3 text-sm font-medium text-white"
                >
                  <Download className="h-4 w-4" />
                  <span>Download .sql</span>
                </button>
              </div>
            </div>
          ) : statusError ? (
            <div className="rounded-2xl border border-[#DCE4DE] bg-white p-7 sm:p-8 space-y-4">
              <div className="flex items-start gap-2.5 text-[#991B1B]">
                <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
                <div>
                  <h2 className="font-display text-lg font-bold text-[#10231C]">
                    Unable to connect to Supabase
                  </h2>
                  <p className="mt-1 text-sm text-[#485B52]">{statusError}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleCopySql}
                  className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] px-3 text-xs font-medium text-[#10231C]"
                >
                  {copiedSql ? <Check className="h-3.5 w-3.5 text-[#0D7A53]" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedSql ? 'Copied SQL' : 'Copy SQL'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSql}
                  className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] px-3 text-xs font-medium text-[#10231C]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download .sql</span>
                </button>
              </div>
              <button
                type="button"
                onClick={onRetryStatus}
                className="w-full min-h-[46px] rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] text-white font-medium text-sm transition-colors"
              >
                Try Again
              </button>
            </div>
          ) : (
            <div className="rounded-2xl border border-[#DCE4DE] bg-white p-7 sm:p-8">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0E3B2E] text-white">
                  {isSetupMode ? <ShieldCheck className="h-5 w-5" /> : <KeyRound className="h-5 w-5" />}
                </div>
                <div>
                  <h2 className="font-display text-2xl font-bold text-[#10231C]">
                    {isSetupMode ? 'First-Run CEO Setup' : 'Sign in'}
                  </h2>
                  <p className="text-xs text-[#485B52]">
                    {isSetupMode
                      ? 'Create the main CEO / Owner account saved in Supabase.'
                      : 'Sign in with your Everpure username and password.'}
                  </p>
                </div>
              </div>

              {isSetupMode && (
                <p className="mt-4 rounded-lg border border-[#DCE4DE] bg-[#F5F8F6] px-3.5 py-2.5 text-xs text-[#485B52] leading-relaxed">
                  This one-time setup closes automatically after the first CEO account is created in Supabase. Afterwards, only the CEO can create manager and salesman logins or reset passwords inside Employees.
                </p>
              )}

              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                {isSetupMode && (
                  <div>
                    <label htmlFor="setup-full-name" className="block text-sm font-medium text-[#10231C]">
                      Full name
                    </label>
                    <input
                      id="setup-full-name"
                      type="text"
                      required
                      autoComplete="name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="CEO / Owner"
                      className="mt-1.5 w-full min-h-[44px] rounded-lg border border-[#DCE4DE] bg-white px-3.5 py-2.5 text-sm text-[#10231C] focus:border-[#115E43]"
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="login-username" className="block text-sm font-medium text-[#10231C]">
                    Username
                  </label>
                  <input
                    id="login-username"
                    type="text"
                    required
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={isSetupMode ? 'ceo' : 'Enter username'}
                    className="mt-1.5 w-full min-h-[44px] rounded-lg border border-[#DCE4DE] bg-white px-3.5 py-2.5 text-sm text-[#10231C] focus:border-[#115E43]"
                  />
                </div>

                <div>
                  <label htmlFor="login-password" className="block text-sm font-medium text-[#10231C]">
                    Password
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={isSetupMode ? 6 : undefined}
                      autoComplete={isSetupMode ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={isSetupMode ? 'Minimum 6 characters' : 'Enter password'}
                      className="w-full min-h-[44px] rounded-lg border border-[#DCE4DE] bg-white pl-3.5 pr-11 py-2.5 text-sm text-[#10231C] focus:border-[#115E43]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-md text-[#667970] hover:bg-[#F2F7F4]"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {isSetupMode && (
                  <div>
                    <label htmlFor="setup-confirm-password" className="block text-sm font-medium text-[#10231C]">
                      Confirm password
                    </label>
                    <input
                      id="setup-confirm-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="mt-1.5 w-full min-h-[44px] rounded-lg border border-[#DCE4DE] bg-white px-3.5 py-2.5 text-sm text-[#10231C] focus:border-[#115E43]"
                    />
                  </div>
                )}

                {error && (
                  <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-sm text-[#991B1B]">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[48px] rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] text-white font-medium text-sm transition-colors disabled:opacity-60"
                >
                  {loading
                    ? isSetupMode
                      ? 'Creating CEO account...'
                      : 'Signing in...'
                    : isSetupMode
                      ? 'Create CEO Account'
                      : 'Sign in to Everpure'}
                </button>
              </form>

              {!isSetupMode && (
                <p className="mt-4 text-xs text-[#667970]">
                  Forgot your password? Ask the CEO / Owner to reset it in Employees → Login Accounts.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
