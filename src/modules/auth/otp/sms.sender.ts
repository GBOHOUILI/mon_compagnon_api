import { Logger } from '@nestjs/common';

export const SMS_SENDER = Symbol('SMS_SENDER');

export interface SmsSender {
  send(to: string, text: string): Promise<void>;
}

/** Development: prints the message instead of sending it. */
export class ConsoleSmsSender implements SmsSender {
  private readonly logger = new Logger('SMS');

  async send(to: string, text: string) {
    this.logger.log(`to ${to}: ${text}`);
  }
}

/** Tests: keeps messages so they can read the codes. */
export class MemorySmsSender implements SmsSender {
  readonly sent: { to: string; text: string }[] = [];

  async send(to: string, text: string) {
    this.sent.push({ to, text });
  }

  lastCodeFor(phone: string): string | undefined {
    const last = this.sent.filter((m) => m.to === phone).at(-1);
    return last?.text.match(/\d{6}/)?.[0];
  }
}
