import type { Config } from './config.js';

export interface Mail {
  to: string;
  subject: string;
  /** One sentence saying what the button does. */
  text: string;
  action: { label: string; url: string };
}

export type Mailer = (mail: Mail) => Promise<void>;

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Sends through Resend. Without a key (development only) the link is printed instead. */
export function createMailer(config: Config): Mailer {
  if (!config.RESEND_API_KEY) {
    return async (mail) => {
      console.log(`\n[email to ${mail.to}] ${mail.subject}\n  ${mail.action.label}: ${mail.action.url}\n`);
    };
  }
  return async ({ to, subject, text, action }) => {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: config.MAIL_FROM || 'Byteferry <onboarding@resend.dev>',
        to: [to],
        subject,
        text: `${text}\n\n${action.url}\n\nIf this was not you, ignore this email.`,
        html: `<p>${escape(text)}</p><p><a href="${escape(action.url)}">${escape(action.label)}</a></p><p>If this was not you, ignore this email.</p>`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    // The address stays out of the log.
    if (!res.ok) throw new Error(`Resend answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  };
}
