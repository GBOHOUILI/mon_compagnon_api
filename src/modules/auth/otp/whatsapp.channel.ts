import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { codeText, type OtpChannel } from './otp.channels.js';

export const WHATSAPP_CHANNEL = Symbol('WHATSAPP_CHANNEL');

const GRAPH = 'https://graph.facebook.com/v23.0';

type MetaReply = {
  messages?: { id: string }[];
  error?: { code?: number; message?: string };
};

/**
 * Meta's Cloud API, authentication template: Meta writes the text, we give
 * the code twice (body and copy-code button).
 */
export class MetaWhatsAppChannel implements OtpChannel {
  readonly kind = 'WHATSAPP' as const;

  constructor(
    private readonly meta: {
      phoneNumberId: string;
      accessToken: string;
      template: string;
      language: string;
    },
  ) {}

  async send(phone: string, code: string) {
    const res = await fetch(`${GRAPH}/${this.meta.phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.meta.accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: phone.replace(/^\+/, ''),
        type: 'template',
        template: {
          name: this.meta.template,
          language: { code: this.meta.language },
          components: [
            { type: 'body', parameters: [{ type: 'text', text: code }] },
            {
              type: 'button',
              sub_type: 'url',
              index: '0',
              parameters: [{ type: 'text', text: code }],
            },
          ],
        },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => ({}))) as MetaReply;
    const id = body.messages?.[0]?.id;
    if (!res.ok || !id)
      throw new Error(
        `WhatsApp ${res.status} ${body.error?.code ?? ''} ${body.error?.message ?? ''}`.trim(),
      );
    return id;
  }
}

/** Development: prints the code instead of sending it. */
export class ConsoleWhatsAppChannel implements OtpChannel {
  readonly kind = 'WHATSAPP' as const;
  private readonly logger = new Logger('WhatsApp');

  async send(phone: string, code: string) {
    this.logger.log(`to ${phone}: ${codeText(code)}`);
    return `console.${randomUUID()}`;
  }
}

/** Tests: keeps the codes, and can be told to refuse. */
export class MemoryWhatsAppChannel implements OtpChannel {
  readonly kind = 'WHATSAPP' as const;
  readonly sent: { to: string; code: string; id: string }[] = [];
  failing = false;

  async send(phone: string, code: string) {
    if (this.failing) throw new Error('WhatsApp refused');
    const id = `wamid.${randomUUID()}`;
    this.sent.push({ to: phone, code, id });
    return id;
  }

  lastCodeFor(phone: string): string | undefined {
    return this.sent.filter((m) => m.to === phone).at(-1)?.code;
  }
}
