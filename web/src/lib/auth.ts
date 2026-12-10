import { useQuery } from '@tanstack/react-query';
import type { AuthConfig } from '@notes/shared';
import { ApiError } from './api';

/** Calls the sign-in service under /api/auth. Errors carry its code. */
async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/auth${path}`, {
      method,
      headers: method === 'POST' ? { 'Content-Type': 'application/json' } : {},
      body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, 'offline', 'Could not reach the server');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 429) throw new ApiError(429, 'slow_down', 'Too many tries. Wait a while and try again.');
    throw new ApiError(res.status, data?.code ?? 'error', data?.message ?? 'Something went wrong');
  }
  return data as T;
}

export const auth = {
  signIn: (email: string, password: string) => call('POST', '/sign-in/email', { email, password, callbackURL: '/login' }),
  signUp: (name: string, email: string, password: string) => call('POST', '/sign-up/email', { name, email, password, callbackURL: '/login' }),
  resendActivation: (email: string) => call('POST', '/send-verification-email', { email, callbackURL: '/login' }),
  github: () => call<{ url: string }>('POST', '/sign-in/social', { provider: 'github', callbackURL: '/', errorCallbackURL: '/login' }),
  forgotPassword: (email: string) => call('POST', '/request-password-reset', { email, redirectTo: '/reset-password' }),
  resetPassword: (token: string, newPassword: string) => call('POST', '/reset-password', { token, newPassword }),
  changePassword: (currentPassword: string, newPassword: string) => call('POST', '/change-password', { currentPassword, newPassword, revokeOtherSessions: true }),
  updateName: (name: string) => call('POST', '/update-user', { name }),
  providers: () => call<{ providerId: string }[]>('GET', '/list-accounts'),
  signOut: () => call('POST', '/sign-out'),
  signOutEverywhere: () => call('POST', '/revoke-sessions'),
  deleteAccount: (password?: string) => call('POST', '/delete-user', password ? { password } : {}),
};

export const useAuthConfig = () =>
  useQuery({
    queryKey: ['auth-config'],
    queryFn: async () => (await (await fetch('/api/auth-config')).json()) as AuthConfig,
    staleTime: Infinity,
  });

/** A full reload, so nothing from the previous account stays in memory. */
export function leaveTo(path: string) {
  try {
    localStorage.removeItem('notes.settings');
  } catch {
    /* ignore */
  }
  window.location.assign(path);
}

/** Only paths inside this app, never another site. */
export const safeNext = (next: string | null) => (next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : '/');
