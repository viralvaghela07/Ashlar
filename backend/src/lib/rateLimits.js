import crypto from 'node:crypto';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { config } from '../config.js';

const MINUTE = 60_000;
const limiter = (windowMs, limit, message, extra = {}) => rateLimit({
  windowMs, limit, standardHeaders: 'draft-8', legacyHeaders: false, message: { message }, ...extra,
});
const ip = (req) => ipKeyGenerator(req.clientIp ?? '');
const account = (req) => crypto.createHash('sha256').update(String(req.body?.email ?? '').trim().toLowerCase()).digest('hex');
const tooManyLogins = 'Too many sign-in attempts. Please wait 15 minutes and try again.';

// Built per app instance so each has its own counters.
export const createLimits = () => ({
  api: limiter(MINUTE, 600, 'Too many requests. Please slow down.'),
  // Failed attempts only: per account+IP, per account from anywhere (botnets), per IP (password spraying).
  login: [
    limiter(15 * MINUTE, 8, tooManyLogins, { skipSuccessfulRequests: true, keyGenerator: (req) => `${account(req)}|${ip(req)}` }),
    limiter(15 * MINUTE, 40, tooManyLogins, { skipSuccessfulRequests: true, keyGenerator: account }),
    limiter(15 * MINUTE, 60, tooManyLogins, { skipSuccessfulRequests: true, keyGenerator: ip }),
  ],
  register: limiter(60 * MINUTE, config.NODE_ENV === 'test' ? 1000 : 10, 'Too many registrations from this address. Please try again later.'),
  password: limiter(15 * MINUTE, 8, 'Too many attempts. Please try again later.', { keyGenerator: (req) => req.user?.userId ?? ip(req) }),
  issues: limiter(60 * MINUTE, 10, 'Too many reports submitted. Please try again later.'),
  reset: limiter(60 * MINUTE, 8, 'Too many requests. Please try again in an hour.'),
  uploads: limiter(60 * MINUTE, 60, 'Too many uploads. Please try again later.', { keyGenerator: (req) => req.user?.userId ?? ip(req) }),
});
