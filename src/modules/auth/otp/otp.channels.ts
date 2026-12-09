import type { OtpChannel as OtpChannelKind } from '../../../generated/prisma/client.js';
import type { MailSender } from '../../notifications/email/mail.sender.js';
import { loginCodeMail } from '../../notifications/email/mail.templates.js';
import type { SmsSender } from './sms.sender.js';

export type { OtpChannelKind };

/** The channels login codes go through, in the order they are tried. */
export const OTP_CHANNELS = Symbol('OTP_CHANNELS');

export interface OtpChannel {
  readonly kind: OtpChannelKind;
  /**
   * Throws when refused at once; returns the provider's message id when it
   * gives one. `email`: where an e-mail code goes, chosen by the service.
   */
  send(phone: string, code: string, email?: string): Promise<string | null>;
}

export const codeText = (code: string) =>
  `Mon Compagnon : votre code est ${code}. Il expire dans 5 minutes. Ne le communiquez à personne.`;

export class SmsOtpChannel implements OtpChannel {
  readonly kind = 'SMS' as const;

  constructor(private readonly sms: SmsSender) {}

  async send(phone: string, code: string) {
    await this.sms.send(phone, codeText(code));
    return null;
  }
}

export class EmailOtpChannel implements OtpChannel {
  readonly kind = 'EMAIL' as const;

  constructor(private readonly mail: MailSender) {}

  async send(_phone: string, code: string, email?: string) {
    if (!email) throw new Error('No address');
    await this.mail.send(loginCodeMail(email, code));
    return null;
  }
}
