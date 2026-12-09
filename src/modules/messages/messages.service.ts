import { Injectable, NotFoundException } from '@nestjs/common';
import { FieldCipher } from '../../core/crypto/field-cipher.js';
import { CircleAccess } from '../seniors/circle-access.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { COMPANION_WINDOW_MS } from './message.rules.js';
import { MessagesRepository } from './messages.repository.js';

const PAGE = 50;
export { COMPANION_WINDOW_MS } from './message.rules.js';

type Row = Awaited<ReturnType<MessagesRepository['page']>>[number];

@Injectable()
export class MessagesService {
  constructor(
    private readonly messages: MessagesRepository,
    private readonly access: CircleAccess,
    private readonly cipher: FieldCipher,
    private readonly notifications: NotificationsService,
  ) {}

  async thread(seniorId: string, userId: string, before?: string) {
    await this.allowed(seniorId, userId);
    const rows = await this.messages.page(seniorId, PAGE + 1, before);
    return {
      // Read top to bottom: the page is fetched newest first, then turned.
      items: rows
        .slice(0, PAGE)
        .reverse()
        .map((m) => this.view(m, userId)),
      nextCursor: rows.length > PAGE ? rows[PAGE - 1].id : null,
    };
  }

  async send(seniorId: string, userId: string, body: string) {
    await this.allowed(seniorId, userId);
    const row = await this.messages.create(
      seniorId,
      userId,
      this.cipher.encrypt(body),
    );
    // Writing in a thread means having read it up to there.
    await this.messages.markRead(seniorId, userId, row.createdAt);
    await this.notifications.messagePosted(seniorId, userId);
    return this.view(row, userId);
  }

  async read(seniorId: string, userId: string): Promise<void> {
    await this.allowed(seniorId, userId);
    await this.messages.markRead(seniorId, userId, new Date());
    await this.notifications.messagesRead(seniorId, userId);
  }

  async conversations(userId: string) {
    const seniors = await this.messages.threadSeniors(userId, this.since());
    return Promise.all(
      seniors.map(async (s) => {
        const [last, unread] = await Promise.all([
          this.messages.last(s.id),
          this.messages.unread(s.id, userId),
        ]);
        return {
          seniorId: s.id,
          seniorName: `${s.firstName} ${s.lastName}`,
          lastMessage: last && {
            body: this.cipher.decrypt(last.bodyEnc),
            authorFirstName: last.author.firstName,
            createdAt: last.createdAt,
          },
          unread,
        };
      }),
    );
  }

  /** Circle members, then companions of a recent visit. */
  async canOpen(seniorId: string, userId: string): Promise<boolean> {
    if (await this.access.membership(seniorId, userId)) return true;
    return this.messages.companionHasVisit(seniorId, userId, this.since());
  }

  private async allowed(seniorId: string, userId: string): Promise<void> {
    if (!(await this.canOpen(seniorId, userId)))
      throw new NotFoundException('Senior not found');
  }

  private since() {
    return new Date(Date.now() - COMPANION_WINDOW_MS);
  }

  private view(m: Row, userId: string) {
    return {
      id: m.id,
      body: this.cipher.decrypt(m.bodyEnc),
      createdAt: m.createdAt,
      author: m.author,
      mine: m.authorId === userId,
    };
  }
}
