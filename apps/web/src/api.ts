import type {
  ApiError,
  AutoTagRuleDto,
  NoteDto,
  NoteListResponse,
  PublicUser,
  ReminderChannel,
  ReminderDto,
  TagDto,
} from '@mindinbox/shared';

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

function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') search.set(k, String(v));
  const str = search.toString();
  return str ? `?${str}` : '';
}

export interface NoteQuery {
  q?: string;
  tag?: string;
  from?: string;
  to?: string;
  archived?: 'true' | 'false' | 'all';
  pinned?: boolean;
  limit?: number;
  cursor?: string;
}

export const notesApi = {
  list: (query: NoteQuery = {}) => api<NoteListResponse>(`/api/notes${qs({ ...query })}`),
  create: (text: string) => api<{ note: NoteDto }>('/api/notes', { method: 'POST', body: { text } }),
  update: (id: string, body: { text?: string; isPinned?: boolean; isArchived?: boolean }) =>
    api<{ note: NoteDto }>(`/api/notes/${id}`, { method: 'PATCH', body }),
  setTags: (id: string, tags: string[]) => api<{ note: NoteDto }>(`/api/notes/${id}/tags`, { method: 'PUT', body: { tags } }),
  toggleItem: (id: string, itemId: string, checked: boolean) =>
    api<{ note: NoteDto }>(`/api/notes/${id}/checklist/${itemId}`, { method: 'PATCH', body: { checked } }),
  remove: (id: string) => api<{ ok: true }>(`/api/notes/${id}`, { method: 'DELETE' }),
};

export const tagsApi = {
  list: () => api<{ tags: TagDto[] }>('/api/tags'),
  create: (name: string, color?: string) => api<{ tag: TagDto }>('/api/tags', { method: 'POST', body: { name, color } }),
  update: (id: string, body: Partial<Pick<TagDto, 'color' | 'sortOrder' | 'isHidden'>>) =>
    api<{ tag: TagDto }>(`/api/tags/${id}`, { method: 'PATCH', body }),
  remove: (id: string) => api<{ ok: true }>(`/api/tags/${id}`, { method: 'DELETE' }),
};

export const rulesApi = {
  list: () => api<{ rules: AutoTagRuleDto[] }>('/api/auto-tag-rules'),
  create: (keyword: string, tag: string) => api<{ rule: AutoTagRuleDto }>('/api/auto-tag-rules', { method: 'POST', body: { keyword, tag } }),
  remove: (id: string) => api<{ ok: true }>(`/api/auto-tag-rules/${id}`, { method: 'DELETE' }),
};

export const remindersApi = {
  list: (query: { status?: 'upcoming' | 'past' | 'all'; from?: string; to?: string; limit?: number } = {}) =>
    api<{ reminders: ReminderDto[] }>(`/api/reminders${qs(query)}`),
  update: (id: string, body: { message?: string; remindAt?: string; targetChannel?: ReminderChannel }) =>
    api<{ reminder: ReminderDto }>(`/api/reminders/${id}`, { method: 'PATCH', body }),
  done: (id: string) => api<{ reminder: ReminderDto }>(`/api/reminders/${id}/done`, { method: 'POST' }),
  cancel: (id: string) => api<{ reminder: ReminderDto }>(`/api/reminders/${id}/cancel`, { method: 'POST' }),
};
