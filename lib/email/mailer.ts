import nodemailer from 'smtp-mailer';

/**
 * Outbound email via configurable SMTP (ADR 0010/0011). Clients have no login —
 * all contact with them is outbound email — and staff notifications that need an
 * email copy go through here too. The transport is built from environment
 * variables so deployment stays host-agnostic: it works against the client's own
 * mail server or any provider with no code change.
 *
 *   SMTP_HOST     mail server hostname (required for sending)
 *   SMTP_PORT     defaults to 587
 *   SMTP_SECURE   'true' to use TLS on connect (port 465); otherwise STARTTLS
 *   SMTP_USER     auth username (auth is omitted entirely when unset)
 *   SMTP_PASS     auth password
 *   SMTP_FROM     the From header, e.g. "Robust <no-reply@robust.example>"
 */

export interface OutboundAttachment {
  filename: string;
  content: Buffer;
  contentType?: string;
}

export interface OutboundEmail {
  to: string;
  subject: string;
  text?: string;
  html?: string;
  attachments?: OutboundAttachment[];
}

export interface Mailer {
  send(email: OutboundEmail): Promise<void>;
}

const DEFAULT_FROM = 'Robust <no-reply@robust.local>';

function buildEnvMailer(): Mailer {
  const host = process.env.SMTP_HOST;
  if (!host) throw new Error('Outgoing email is not configured. No message was sent.');
  const from = process.env.SMTP_FROM ?? DEFAULT_FROM;

  const transport = nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === 'true',
    requireTLS: process.env.SMTP_SECURE !== 'true',
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      : undefined,
  });

  return {
    async send(email) {
      await transport.sendMail({ from, ...email });
    },
  };
}

let override: Mailer | null = null;
let cached: Mailer | null = null;

/** Swap in a capturing Mailer for integration tests; pass null to reset. */
export function setMailerForTests(mailer: Mailer | null): void {
  override = mailer;
  if (mailer === null) cached = null;
}

export function getMailer(): Mailer {
  return override ?? (cached ??= buildEnvMailer());
}
