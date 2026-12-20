import type { Context } from 'hono';
import type { z } from 'zod';
import { validationError } from './errors.js';

type Result<T> = { ok: true; data: T } | { ok: false; response: Response };

/** Parses and validates a JSON body; on failure returns a ready 400 response. */
export async function parseBody<S extends z.ZodTypeAny>(c: Context, schema: S): Promise<Result<z.infer<S>>> {
  const raw = await c.req.json().catch(() => undefined);
  const parsed = schema.safeParse(raw);
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false, response: validationError(c, parsed.error) };
}

/** Validates query-string parameters the same way. */
export function parseQuery<S extends z.ZodTypeAny>(c: Context, schema: S): Result<z.infer<S>> {
  const parsed = schema.safeParse(c.req.query());
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false, response: validationError(c, parsed.error) };
}
