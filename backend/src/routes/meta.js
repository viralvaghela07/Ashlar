import { Router } from 'express';
import { config } from '../config.js';
import { mailEnabled } from '../lib/mail.js';

/** What the interface needs to know before anyone signs in. */
export default function metaRoutes() {
  const r = Router();
  r.get('/', (req, res) => {
    res.json({ utcOffset: config.APP_UTC_OFFSET, passwordResetByEmail: mailEnabled });
  });
  return r;
}
