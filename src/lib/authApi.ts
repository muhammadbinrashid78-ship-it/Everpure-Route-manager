import type { UserRole } from '../types/domain';
import { getSupabaseClient, isSupabaseConfigured } from './supabase';

export interface AppUser {
  id: string;
  username: string;
  fullName: string;
  role: UserRole;
  employeeId: string | null;
  canManageDailyAssignments: boolean;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AuthStatus {
  initialized: boolean;
}

export interface AuthSessionPayload {
  token: string;
  user: AppUser;
}

// Keep the session token strictly in JavaScript memory (never localStorage or sessionStorage).
let memoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

function mapSupabaseError(message: string): string {
  if (/Could not find the function public\.everpure_/i.test(message)) {
    return 'Run supabase/migrations/everpure_complete_setup.sql in your Supabase SQL Editor first.';
  }
  return message || 'Request failed.';
}

async function callAuthRpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase is not connected. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY first.');
  }
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Supabase client is unavailable.');
  }
  const { data, error } = await supabase.rpc(name, args);
  if (error) {
    throw new Error(mapSupabaseError(error.message));
  }
  return data as T;
}

export async function fetchAuthStatus(): Promise<AuthStatus> {
  const data = await callAuthRpc<{ initialized: boolean }>('everpure_auth_status');
  return { initialized: Boolean(data?.initialized) };
}

export async function pingSupabaseConnection(): Promise<{
  connected: true;
  latencyMs: number;
  checkedAt: string;
}> {
  const start = performance.now();
  await callAuthRpc<{ initialized: boolean }>('everpure_auth_status');
  const latencyMs = Math.max(1, Math.round(performance.now() - start));
  return {
    connected: true,
    latencyMs,
    checkedAt: new Date().toLocaleTimeString(),
  };
}

export async function setupFirstCeo(input: {
  fullName: string;
  username: string;
  password: string;
}): Promise<AuthSessionPayload> {
  const data = await callAuthRpc<AuthSessionPayload>('everpure_auth_setup', {
    p_full_name: input.fullName.trim() || 'CEO / Owner',
    p_username: input.username.trim().toLowerCase(),
    p_password: input.password,
  });
  setAuthToken(data.token);
  return data;
}

export async function loginWithPassword(input: {
  username: string;
  password: string;
}): Promise<AuthSessionPayload> {
  const data = await callAuthRpc<AuthSessionPayload>('everpure_auth_login', {
    p_username: input.username.trim().toLowerCase(),
    p_password: input.password,
  });
  setAuthToken(data.token);
  return data;
}

export async function fetchCurrentUser(): Promise<{ user: AppUser }> {
  if (!memoryAuthToken) throw new Error('Authentication required.');
  return callAuthRpc<{ user: AppUser }>('everpure_auth_me', { p_token: memoryAuthToken });
}

export async function logoutSession(): Promise<void> {
  const token = memoryAuthToken;
  setAuthToken(null);
  if (!token || !isSupabaseConfigured()) return;
  try {
    await callAuthRpc('everpure_auth_logout', { p_token: token });
  } catch {
    // Token is already cleared from memory.
  }
}

export async function fetchUsers(): Promise<AppUser[]> {
  if (!memoryAuthToken) throw new Error('Authentication required.');
  const data = await callAuthRpc<{ users: AppUser[] }>('everpure_list_users', {
    p_token: memoryAuthToken,
  });
  return data.users || [];
}

export async function createUserAccount(input: {
  fullName: string;
  username: string;
  password: string;
  role: UserRole;
  employeeId: string | null;
  canManageDailyAssignments: boolean;
}): Promise<AppUser> {
  if (!memoryAuthToken) throw new Error('Authentication required.');
  const data = await callAuthRpc<{ user: AppUser }>('everpure_create_user', {
    p_token: memoryAuthToken,
    p_full_name: input.fullName.trim(),
    p_username: input.username.trim().toLowerCase(),
    p_password: input.password,
    p_role: input.role,
    p_employee_id: input.employeeId || null,
    p_can_manage: input.role === 'admin' || (input.role === 'manager' && input.canManageDailyAssignments),
  });
  return data.user;
}

export async function resetUserPassword(userId: string, newPassword: string): Promise<AppUser> {
  if (!memoryAuthToken) throw new Error('Authentication required.');
  const data = await callAuthRpc<{ user: AppUser }>('everpure_reset_password', {
    p_token: memoryAuthToken,
    p_user_id: userId,
    p_new_password: newPassword,
  });
  return data.user;
}

export async function updateUserAccount(
  userId: string,
  patch: Partial<{
    fullName: string;
    role: UserRole;
    employeeId: string | null;
    canManageDailyAssignments: boolean;
    active: boolean;
  }>
): Promise<AppUser> {
  if (!memoryAuthToken) throw new Error('Authentication required.');
  const data = await callAuthRpc<{ user: AppUser }>('everpure_update_user', {
    p_token: memoryAuthToken,
    p_user_id: userId,
    p_full_name: patch.fullName ?? null,
    p_role: patch.role ?? null,
    p_employee_id: patch.employeeId ?? null,
    p_can_manage: patch.canManageDailyAssignments ?? null,
    p_active: patch.active ?? null,
  });
  return data.user;
}

export async function deleteUserAccount(userId: string): Promise<void> {
  if (!memoryAuthToken) throw new Error('Authentication required.');
  await callAuthRpc('everpure_delete_user', {
    p_token: memoryAuthToken,
    p_user_id: userId,
  });
}
