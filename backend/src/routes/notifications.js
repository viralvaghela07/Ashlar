import { Router } from 'express';
import { db, bool, iso } from '../db.js';
import { requireAuth } from '../lib/guards.js';
import { forbidden } from '../lib/http.js';

const toDto = (n) => ({
  notificationId: n.notification_id, title: n.title, message: n.message, notificationType: n.notification_type, isRead: bool(n.is_read), createdAt: iso(n.created_at),
});

export default function notificationRoutes() {
  const r = Router();
  r.use(requireAuth);
  r.param('userId', (req, res, next, userId) => next(userId === req.user.userId ? undefined : forbidden()));

  r.get('/user/:userId', async (req, res) => {
    const rows = await db.query('SELECT * FROM notifications WHERE user_id = ? ORDER BY is_read, created_at DESC LIMIT 100', [req.user.userId]);
    res.json(rows.map(toDto));
  });

  r.put('/user/:userId/read-all', async (req, res) => {
    await db.query('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0', [req.user.userId]);
    res.json({ message: 'All notifications marked as read' });
  });

  r.put('/:id/read', async (req, res) => {
    await db.query('UPDATE notifications SET is_read = 1 WHERE notification_id = ? AND user_id = ?', [req.params.id, req.user.userId]);
    res.json({ message: 'Notification marked as read' });
  });

  return r;
}
