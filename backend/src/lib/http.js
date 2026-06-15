import { z } from 'zod';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const badRequest = (m) => new HttpError(400, m);
export const forbidden = (m = 'You do not have access to this resource.') => new HttpError(403, m);
export const notFound = (m = 'Not found.') => new HttpError(404, m);
export const conflict = (m) => new HttpError(409, m);

/** Parse untrusted input; unknown keys are dropped, so nothing can be mass-assigned. */
export function parse(schema, input) {
  const result = schema.safeParse(input ?? {});
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const field = issue.path.join('.');
  throw badRequest(field ? `${field}: ${issue.message}` : issue.message);
}

const blankToNull = (v) => (typeof v === 'string' && v.trim() === '' ? null : v);
export const optional = (schema) => z.preprocess(blankToNull, schema.nullish());

export const text = (max) => z.string().trim().min(1, 'is required').max(max);
export const optText = (max) => optional(z.string().trim().max(max));
export const optNumber = (min, max) => optional(z.coerce.number().min(min).max(max));
export const uuid = z.string().regex(/^[0-9a-fA-F-]{36}$/, 'is not a valid id');
export const intId = z.coerce.number().int().positive();
export const email = z.string().trim().toLowerCase().max(255).pipe(z.email('is not a valid email address'));
export const phone = z.string().trim().regex(/^[+\d][\d\s()-]{5,19}$/, 'is not a valid phone number');
export const imageUrl = (max) => z.string().trim().max(max).regex(/^(https?:\/\/|\/(?!\/))/, 'must be an http(s) URL');

const isRealDate = (s) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
};
export const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD').refine(isRealDate, 'is not a valid date');
export const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'must be HH:mm').transform((t) => (t.length === 5 ? `${t}:00` : t));
export const dateTime = z.string().transform((value, ctx) => {
  const [d, t, ...rest] = value.split('T');
  const day = date.safeParse(d);
  const clock = time.safeParse(t);
  if (rest.length || !day.success || !clock.success) {
    ctx.addIssue({ code: 'custom', message: 'must be YYYY-MM-DDTHH:mm' });
    return z.NEVER;
  }
  return { date: day.data, time: clock.data, sql: `${day.data} ${clock.data}` };
});
