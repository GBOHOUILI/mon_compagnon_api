import { Logger } from '@nestjs/common';

export const MAIL_SENDER = Symbol('MAIL_SENDER');

export type Mail = { to: string; subject: string; text: string; html: string };

export interface MailSender {
  send(mail: Mail): Promise<void>;
}

/** Development: prints the e-mail instead of sending it. */
export class ConsoleMailSender implements MailSender {
  private readonly logger = new Logger('Mail');

  async send({ to, subject, text }: Mail) {
    this.logger.log(`to ${to}: ${subject}\n${text}`);
  }
}

/** Tests: keeps e-mails, and can be told to fail. */
export class MemoryMailSender implements MailSender {
  readonly sent: Mail[] = [];
  failing = false;

  async send(mail: Mail) {
    if (this.failing) throw new Error('Mail provider unavailable');
    this.sent.push(mail);
  }
}

/** Brevo's transactional API (https://developers.brevo.com). */
export class BrevoMailSender implements MailSender {
  constructor(
    private readonly apiKey: string,
    private readonly from: { email: string; name: string },
  ) {}

  async send({ to, subject, text, html }: Mail) {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': this.apiKey,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        sender: this.from,
        to: [{ email: to }],
        subject,
        textContent: text,
        htmlContent: html,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok)
      throw new Error(
        `Brevo ${res.status}: ${(await res.text()).slice(0, 200)}`,
      );
  }
}
