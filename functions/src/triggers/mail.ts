// Sends each queued email through SMTP (for example a Gmail address with an app password).
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import nodemailer from 'nodemailer';
import { bucket, FieldValue, REGION } from '../lib/admin.js';
import { MAIL_FROM_NAME, SMTP_HOST, SMTP_PASS, SMTP_PORT, SMTP_USER } from '../lib/env.js';
import type { QueuedMail } from '../lib/mail.js';

let transport: nodemailer.Transporter | null = null;
function mailer() {
  if (!transport) {
    const port = Number(SMTP_PORT.value());
    transport = nodemailer.createTransport({
      host: SMTP_HOST.value(),
      port,
      secure: port === 465,
      auth: { user: SMTP_USER.value(), pass: SMTP_PASS.value() }
    });
  }
  return transport;
}

export const sendMail = onDocumentCreated(
  { document: '_private/mail/queue/{id}', region: REGION, secrets: ['SMTP_USER', 'SMTP_PASS'], memory: '512MiB' },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const m = snap.data() as QueuedMail & { status: string };
    if (m.status !== 'queued') return;
    try {
      const attachments = await Promise.all(
        (m.attachments ?? []).map(async (a) => {
          const [content] = await bucket().file(a.storagePath).download();
          return { filename: a.filename, content, contentType: a.contentType };
        })
      );
      const info = await mailer().sendMail({
        from: { name: MAIL_FROM_NAME.value(), address: SMTP_USER.value() },
        to: m.to.length === 1 ? m.to : undefined,
        bcc: m.to.length > 1 ? m.to : undefined, // property managers don't see each other's addresses
        replyTo: m.replyTo,
        subject: m.subject,
        html: m.html,
        attachments
      });
      await snap.ref.update({ status: 'sent', sentAt: FieldValue.serverTimestamp(), messageId: info.messageId });
    } catch (e) {
      console.error('email failed', e);
      await snap.ref.update({ status: 'error', error: String((e as Error).message ?? e).slice(0, 500), failedAt: FieldValue.serverTimestamp() });
    }
  }
);
