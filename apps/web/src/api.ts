import type { ApiError, PublicUser } from '@mindinbox/shared';

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? 'GET',
      credentials: 'same-origin',
      headers: init.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiRequestError(0, 'network_error', 'Could not reach the MindInbox server.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data ?? {}) as Partial<ApiError>;
    throw new ApiRequestError(res.status, err.code ?? 'error', err.error ?? `Request failed (${res.status}).`, err.fields);
  }
  return data as T;
}

export const auth = {
  me: () => api<{ user: PublicUser }>('/api/auth/me'),
  login: (email: string, password: string) =>
    api<{ user: PublicUser }>('/api/auth/login', { method: 'POST', body: { email, password } }),
  register: (body: { email: string; password: string; displayName?: string; timezone?: string }) =>
    api<{ user: PublicUser }>('/api/auth/register', { method: 'POST', body }),
  logout: () => api<{ ok: true }>('/api/auth/logout', { method: 'POST' }),
  update: (body: Partial<Pick<PublicUser, 'displayName' | 'timezone' | 'preferredReminderChannel'>>) =>
    api<{ user: PublicUser }>('/api/auth/me', { method: 'PATCH', body }),
  changePassword: (currentPassword: string, newPassword: string) =>
    api<{ ok: true }>('/api/auth/password', { method: 'POST', body: { currentPassword, newPassword } }),
  revokeOtherSessions: () => api<{ ok: true }>('/api/auth/sessions/revoke-others', { method: 'POST' }),
  rotateInboundEmail: () => api<{ user: PublicUser }>('/api/auth/inbound-email-token/rotate', { method: 'POST' }),
};
