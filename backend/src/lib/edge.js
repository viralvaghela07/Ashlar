import net from 'node:net';
import { config } from '../config.js';
import { safeEqual } from './crypto.js';
import { forbidden } from './http.js';

/**
 * In production the API only answers requests that came through our own site: Vercel adds a secret
 * header to everything it proxies. That closes the public Railway URL, and it is also what makes the
 * client address trustworthy, because Vercel overwrites the forwarding headers a visitor sends.
 */
export function edgeGuard(req, res, next) {
  req.clientIp = req.ip;
  if (config.ORIGIN_SECRET) {
    if (!safeEqual(req.get('x-origin-secret') ?? '', config.ORIGIN_SECRET)) throw forbidden('Not available.');
    const forwarded = (req.get('x-vercel-forwarded-for') ?? req.get('x-forwarded-for') ?? '').split(',')[0].trim();
    if (net.isIP(forwarded)) req.clientIp = forwarded;
    delete req.headers['x-origin-secret'];
  }
  next();
}
