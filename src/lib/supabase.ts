import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';

export const MAP_TILE_URL =
  (import.meta.env.VITE_MAP_TILE_URL as string | undefined)?.trim() ||
  'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

export function isSupabaseConfigured(): boolean {
  return (
    Boolean(supabaseUrl) &&
    Boolean(supabaseAnonKey) &&
    supabaseUrl.startsWith('https://') &&
    !supabaseUrl.includes('MY_SUPABASE')
  );
}

let clientInstance: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) {
    return null;
  }
  if (!clientInstance) {
    clientInstance = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        // Built-in Everpure auth uses Supabase RPCs; never store auth data in browser storage.
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  }
  return clientInstance;
}

export function getSupabaseConnectionInfo() {
  let urlHost: string | null = null;
  let projectRef: string | null = null;

  if (isSupabaseConfigured()) {
    try {
      const host = new URL(supabaseUrl).host;
      urlHost = host;
      const match = host.match(/^([^.]+)\.supabase\.co$/i);
      projectRef = match ? match[1] : null;
    } catch {
      urlHost = null;
      projectRef = null;
    }
  }

  return {
    configured: isSupabaseConfigured(),
    urlHost,
    projectRef,
  };
}
