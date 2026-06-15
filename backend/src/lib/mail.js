import nodemailer from 'nodemailer';
import { config } from '../config.js';

const transport = config.SMTP_HOST ? nodemailer.createTransport({
  host: config.SMTP_HOST,
  port: config.SMTP_PORT,
  secure: config.SMTP_PORT === 465,
  requireTLS: config.SMTP_PORT !== 465,
  auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } : undefined,
}) : null;
export const mailEnabled = Boolean(transport || config.RESEND_API_KEY);

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ENTITIES[c]);

/** heading/paragraphs/button are plain text and are escaped here, so names cannot inject markup. */
export function renderEmail({ heading, paragraphs, button }) {
  const body = paragraphs.map((p) => `<p style="color:#1b1f1d;font-size:16px;line-height:1.6;margin:0 0 16px">${escapeHtml(p)}</p>`).join('');
  const cta = button ? `<p style="margin:28px 0"><a href="${escapeHtml(button.url)}" style="display:inline-block;background:#0b5d43;color:#ffffff;padding:15px 28px;text-decoration:none;border-radius:10px;font-weight:600">${escapeHtml(button.label)}</a></p>
    <p style="color:#57605b;font-size:13px;word-break:break-all">If the button does not work, open ${escapeHtml(button.url)}</p>` : '';
  return `<!DOCTYPE html><html lang="en"><body style="margin:0;padding:24px;background:#f3f0e8;font-family:Figtree,'Segoe UI',Arial,sans-serif">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden">
    <div style="background:#0a3328;border-bottom:6px solid #f5b83d;padding:24px 32px;color:#ffffff;font-size:22px;font-weight:700;letter-spacing:-.5px">Ashlar</div>
    <div style="padding:32px"><h1 style="color:#1b1f1d;margin:0 0 18px;font-size:24px;line-height:1.25;letter-spacing:-.5px">${escapeHtml(heading)}</h1>${body}${cta}</div>
    <div style="padding:18px 32px;border-top:1px solid #dfe2e0;color:#57605b;font-size:13px">Ashlar is not an emergency service. If a life may be in danger, call 112.</div>
  </div></body></html>`;
}

export async function sendMail(to, subject, content) {
  if (!mailEnabled) return;
  const message = { from: config.MAIL_FROM || config.SMTP_USER, to, subject, html: renderEmail(content) };
  if (!config.RESEND_API_KEY) return void await transport.sendMail(message);
  // Over HTTPS, because hosts such as Railway block SMTP on their smaller plans.
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${config.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify(message),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw Object.assign(new Error('Resend rejected the message'), { code: `RESEND_${response.status}` });
}

/** For mail that accompanies an action which already succeeded. */
export function sendMailInBackground(to, subject, content) {
  sendMail(to, subject, content).catch((err) => console.error('Email failed:', err.code ?? err.name));
}
