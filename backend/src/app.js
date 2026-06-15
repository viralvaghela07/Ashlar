import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { db } from './db.js';
import { edgeGuard } from './lib/edge.js';
import { adminTwoFactorGuard, csrfGuard } from './lib/guards.js';
import { HttpError } from './lib/http.js';
import { createLimits } from './lib/rateLimits.js';
import { sessionMiddleware } from './lib/sessions.js';
import adminRoutes from './routes/admin.js';
import appointmentRoutes from './routes/appointments.js';
import authRoutes from './routes/auth.js';
import consentRoutes from './routes/consents.js';
import doctorRoutes from './routes/doctors.js';
import emergencyRoutes from './routes/emergencies.js';
import fileRoutes from './routes/files.js';
import issueRoutes from './routes/issues.js';
import metaRoutes from './routes/meta.js';
import medicalRoutes from './routes/medical.js';
import notificationRoutes from './routes/notifications.js';
import patientRoutes from './routes/patients.js';
import reviewRoutes from './routes/reviews.js';
import slotRoutes from './routes/slots.js';

export function createApp() {
  const app = express();
  const limits = createLimits();
  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY);

  // This server only returns JSON and documents; the pages and their own CSP are served by the frontend host.
  app.use(helmet({
    contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    strictTransportSecurity: config.isProduction ? { maxAge: 63_072_000, includeSubDomains: true } : false,
    referrerPolicy: { policy: 'no-referrer' },
    frameguard: { action: 'deny' },
  }));

  const api = express.Router();
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store'); // medical data must not linger in browser or proxy caches
    next();
  });
  api.get('/health', async (req, res) => {
    await db.query('SELECT 1');
    res.json({ status: 'ok' });
  });
  api.use(edgeGuard, limits.api, csrfGuard, express.json({ limit: '50kb' }), cookieParser(), sessionMiddleware, adminTwoFactorGuard);
  api.use('/auth', authRoutes(limits));
  api.use('/meta', metaRoutes());
  api.use('/patients', patientRoutes());
  api.use('/doctors', doctorRoutes(limits));
  api.use('/slots', slotRoutes());
  api.use('/appointments', appointmentRoutes());
  api.use('/emergency-requests', emergencyRoutes());
  api.use('/consent-requests', consentRoutes());
  api.use('/reviews', reviewRoutes());
  api.use('/notifications', notificationRoutes());
  api.use('/files', fileRoutes());
  api.use('/admin', adminRoutes());
  api.use('/issues', issueRoutes(limits));
  api.use(medicalRoutes(limits));
  api.use((req, res) => res.status(404).json({ message: 'Not found.' }));
  app.use('/api', api);

  app.use((req, res) => res.status(404).json({ message: 'Not found.' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const { status, message } = describeError(err);
    if (status >= 500) console.error(`${req.method} ${req.baseUrl}${req.route?.path ?? ''} failed:`, err.stack ?? err);
    if (res.headersSent) return res.destroy();
    res.status(status).json({ message });
  });
  return app;
}

function describeError(err) {
  if (err instanceof HttpError) return { status: err.status, message: err.message };
  if (err.code === 'LIMIT_FILE_SIZE') return { status: 413, message: 'File is too large (10 MB maximum).' };
  if (err.name === 'MulterError') return { status: 400, message: 'Invalid upload.' };
  if (err.code === 'ER_DUP_ENTRY') return { status: 409, message: 'This already exists.' };
  // body-parser / static-file errors
  if (err.status >= 400 && err.status < 500) return { status: err.status, message: 'Invalid request.' };
  // Anything else may contain SQL or paths: log it, never send it.
  return { status: 500, message: 'Something went wrong. Please try again.' };
}
