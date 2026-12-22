import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, RefreshCw, ShieldCheck, Upload } from 'lucide-react';
import type { EverpureDataset } from '../types/domain';
import { pingSupabaseConnection } from '../lib/authApi';
import {
  exportWorkspaceBackup,
  parseWorkspaceBackup,
  type ParsedWorkspaceBackup,
} from '../lib/backup';
import { getSupabaseConnectionInfo } from '../lib/supabase';
import completeSetupSql from '../../supabase/migrations/everpure_complete_setup.sql?raw';
import { ConfirmDialog } from './ConfirmDialog';

interface SetupViewProps {
  dataset: EverpureDataset;
  onRestoreBackup: (dataset: EverpureDataset) => Promise<void>;
}

type LiveCheckState =
  | { status: 'checking' }
  | { status: 'connected'; latencyMs: number; checkedAt: string }
  | { status: 'error'; message: string; checkedAt: string }
  | { status: 'unconfigured' };

export const SetupView: React.FC<SetupViewProps> = ({
  dataset,
  onRestoreBackup,
}) => {
  const conn = getSupabaseConnectionInfo();
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [backupNotice, setBackupNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [pendingRestore, setPendingRestore] = useState<ParsedWorkspaceBackup | null>(null);
  const [liveCheck, setLiveCheck] = useState<LiveCheckState>(
    conn.configured ? { status: 'checking' } : { status: 'unconfigured' }
  );

  const runLiveCheck = useCallback(async () => {
    if (!conn.configured) {
      setLiveCheck({ status: 'unconfigured' });
      return;
    }
    setLiveCheck({ status: 'checking' });
    try {
      const res = await pingSupabaseConnection();
      setLiveCheck({
        status: 'connected',
        latencyMs: res.latencyMs,
        checkedAt: res.checkedAt,
      });
    } catch (err) {
      setLiveCheck({
        status: 'error',
        message: err instanceof Error ? err.message : 'Unable to reach Supabase database.',
        checkedAt: new Date().toLocaleTimeString(),
      });
    }
  }, [conn.configured]);

  useEffect(() => {
    void runLiveCheck();
  }, [runLiveCheck]);

  const handleDownloadBackup = () => {
    exportWorkspaceBackup(dataset);
    setBackupNotice({ tone: 'ok', text: 'Downloaded full workspace backup file.' });
  };

  const handleRestoreFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setBackupNotice(null);
    try {
      const parsed = await parseWorkspaceBackup(file);
      setPendingRestore(parsed);
    } catch (err) {
      setBackupNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to read backup file.',
      });
    }
  };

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

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#10231C]">
          Database Setup &amp; Backups
        </h1>
        <p className="mt-1 text-sm text-[#485B52]">
          Everything saves directly in Supabase PostgreSQL with zero local storage and zero Node.js server. Deploy directly on Cloudflare Pages.
        </p>
      </div>

      {/* Live Connection Status */}
      <section className="rounded-xl border border-[#DCE4DE] bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className={`h-3 w-3 rounded-full shrink-0 ${
                liveCheck.status === 'connected'
                  ? 'bg-[#0D7A53]'
                  : liveCheck.status === 'checking'
                    ? 'bg-[#D97706] animate-pulse'
                    : 'bg-[#B91C1C]'
              }`}
              aria-hidden="true"
            />
            <div>
              <h2 className="font-display text-lg font-semibold text-[#10231C]">
                {liveCheck.status === 'connected'
                  ? 'Live — Connected to Supabase'
                  : liveCheck.status === 'checking'
                    ? 'Checking database connection...'
                    : liveCheck.status === 'unconfigured'
                      ? 'Not Connected'
                      : 'Connection Error'}
              </h2>
              <p className="text-xs text-[#485B52]">
                {liveCheck.status === 'connected'
                  ? `Verified at ${liveCheck.checkedAt} · Response ${liveCheck.latencyMs} ms`
                  : liveCheck.status === 'error'
                    ? `Checked at ${liveCheck.checkedAt}`
                    : liveCheck.status === 'unconfigured'
                      ? 'Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to connect.'
                      : 'Pinging configured Supabase database...'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={liveCheck.status === 'checking' || !conn.configured}
            onClick={() => void runLiveCheck()}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] px-3.5 text-xs font-medium text-[#10231C] disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${liveCheck.status === 'checking' ? 'animate-spin' : ''}`} />
            <span>Check Connection</span>
          </button>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-[#E7EDE8] pt-4 text-sm">
          <div>
            <dt className="text-xs font-medium text-[#667970]">Database Host</dt>
            <dd className="mt-1 font-mono text-xs font-medium text-[#10231C] break-all">
              {conn.urlHost || 'Not configured'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-[#667970]">Supabase Project ID</dt>
            <dd className="mt-1 font-mono text-xs font-medium text-[#10231C] break-all">
              {conn.projectRef || '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-[#667970]">Database Engine</dt>
            <dd className="mt-1 text-xs font-medium text-[#10231C]">
              Supabase PostgreSQL
            </dd>
          </div>
        </dl>

        {liveCheck.status === 'error' && (
          <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-medium text-[#991B1B]">
            {liveCheck.message}
          </div>
        )}
      </section>

      {/* One-Click Workspace Backup & Restore */}
      <section className="rounded-xl border border-[#DCE4DE] bg-white p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#10231C]">
              Supabase Backup &amp; Restore
            </h2>
            <p className="mt-1 text-sm text-[#485B52]">
              Download a JSON snapshot of your live Supabase workspace, or restore a backup directly into Supabase. Login accounts are preserved during restore.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] px-4 text-sm font-medium text-white whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>Download Backup</span>
            </button>
            <button
              type="button"
              disabled={restoring}
              onClick={() => restoreInputRef.current?.click()}
              className="min-h-[42px] inline-flex items-center gap-2 rounded-lg border border-[#115E43] bg-white hover:bg-[#F2F7F4] px-4 text-sm font-medium text-[#115E43] whitespace-nowrap disabled:opacity-50"
            >
              <Upload className="h-4 w-4" />
              <span>{restoring ? 'Restoring...' : 'Restore to Supabase'}</span>
            </button>
            <input
              ref={restoreInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={handleRestoreFileChange}
            />
          </div>
        </div>
        {backupNotice && (
          <p
            className={`text-xs font-medium ${
              backupNotice.tone === 'ok' ? 'text-[#0D7A53]' : 'text-[#B91C1C]'
            }`}
          >
            {backupNotice.text}
          </p>
        )}
      </section>

      {/* Step-by-step instructions */}
      <section className="rounded-xl border border-[#DCE4DE] bg-white p-6 space-y-4">
        <h2 className="font-display text-lg font-semibold text-[#10231C]">
          Cloudflare Pages + Supabase deployment checklist
        </h2>

        <ol className="space-y-3 text-sm text-[#485B52]">
          <li>
            <strong className="text-[#10231C]">1.</strong> Create a free Supabase project (Mumbai or Singapore region). You do <strong className="text-[#10231C]">not</strong> need to add users under Supabase Authentication.
          </li>
          <li>
            <strong className="text-[#10231C]">2.</strong> Paste and run the single complete SQL file (<span className="font-mono text-xs text-[#10231C]">everpure_complete_setup.sql</span>) below inside the Supabase SQL Editor.
          </li>
          <li>
            <strong className="text-[#10231C]">3.</strong> Add only these two public keys in Cloudflare Pages → Settings → Environment variables:
            <pre className="mt-2 overflow-x-auto rounded-lg bg-[#0E3B2E] p-3.5 font-mono text-xs text-white">
{`VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_KEY`}
            </pre>
            <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-[#0E3B2E]">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>Never put SUPABASE_SERVICE_ROLE_KEY in Cloudflare Pages or any VITE_ variable.</span>
            </p>
          </li>
          <li>
            <strong className="text-[#10231C]">4.</strong> Build settings: command <span className="font-mono text-xs text-[#10231C]">npm run build</span>, output directory <span className="font-mono text-xs text-[#10231C]">dist</span>. Zero Node.js server required.
          </li>
        </ol>
      </section>

      {/* ONE Complete SQL File */}
      <section className="rounded-xl border border-[#DCE4DE] bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-[#DCE4DE]">
          <div>
            <h2 className="font-display text-base font-semibold text-[#10231C]">
              supabase/migrations/everpure_complete_setup.sql
            </h2>
            <p className="text-xs text-[#667970]">
              One complete SQL file: all 9 locked tables, built-in bcrypt login, CEO account controls, and all database RPC functions.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopySql}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] px-3 text-xs font-medium text-[#10231C]"
            >
              {copiedSql ? <Check className="h-3.5 w-3.5 text-[#0D7A53]" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedSql ? 'Copied' : 'Copy SQL'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadSql}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] px-3 text-xs font-medium text-white"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download .sql</span>
            </button>
          </div>
        </div>
        <pre className="max-h-[420px] overflow-auto bg-[#09261D] p-5 font-mono text-xs leading-relaxed text-[#E5F1EB]">
          {completeSetupSql}
        </pre>
      </section>

      <ConfirmDialog
        open={Boolean(pendingRestore)}
        title="Restore backup into Supabase?"
        description={
          pendingRestore
            ? `This will replace the operational data in Supabase with ${pendingRestore.counts.customers} customer(s), ${pendingRestore.counts.routes} route(s), ${pendingRestore.counts.vehicles} vehicle(s), and ${pendingRestore.counts.employees} employee(s)${pendingRestore.exportedAt ? ` (exported ${pendingRestore.exportedAt.slice(0, 10)})` : ''}. Login accounts are preserved.`
            : ''
        }
        confirmLabel="Restore to Supabase"
        destructive
        onCancel={() => setPendingRestore(null)}
        onConfirm={async () => {
          if (!pendingRestore) return;
          const target = pendingRestore;
          setPendingRestore(null);
          setRestoring(true);
          try {
            await onRestoreBackup(target.dataset);
            setBackupNotice({
              tone: 'ok',
              text: `Restored ${target.counts.customers} customer(s) and ${target.counts.routes} route(s) into Supabase.`,
            });
          } catch (err) {
            setBackupNotice({
              tone: 'err',
              text: err instanceof Error ? err.message : 'Unable to restore backup into Supabase.',
            });
          } finally {
            setRestoring(false);
          }
        }}
      />
    </div>
  );
};
