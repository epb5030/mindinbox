import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { ZodError } from 'zod';
import type { ApiError } from '@mindinbox/shared';

/** Every API error has the same JSON shape (see ApiError); routes never redirect. */
export function apiError(
  c: Context,
  status: ContentfulStatusCode,
  code: string,
  message: string,
  fields?: Record<string, string>,
) {
  const body: ApiError = { error: message, code, ...(fields ? { fields } : {}) };
  return c.json(body, status);
}

export function validationError(c: Context, err: ZodError) {
  const fields: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.join('.') || '_';
    fields[key] ??= issue.message;
  }
  return apiError(c, 400, 'invalid_request', 'Some fields are invalid.', fields);
}
