import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { beninDate } from '../../core/common/benin-time.js';
import type { NotificationKind } from '../../generated/prisma/client.js';
import { COMPANION_WINDOW_MS } from '../messages/message.rules.js';
import { linkFor } from './notification.links.js';
import {
  type NewNotification,
  NotificationsRepository,
  type Recipient,
} from './notifications.repository.js';

const FEED_SIZE = 30;
export const KEEP_DAYS = 90;

/**
 * Writes the bell's lines when something happens. Called once the action is
 * done: a notification that fails is logged, never the user's action undone.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger('Notifications');

  constructor(private readonly repo: NotificationsRepository) {}

  async feed(userId: string) {
    const [rows, unread] = await Promise.all([
      this.repo.feed(userId, FEED_SIZE),
      this.repo.unread(userId),
    ]);
    return {
      unread,
      items: rows.map((n) => ({
        id: n.id,
        kind: n.kind,
        title: n.title,
        link: n.link,
        read: n.readAt !== null,
        createdAt: n.createdAt,
      })),
    };
  }

  async read(userId: string, id?: string): Promise<void> {
    const count = await this.repo.markRead(userId, id ? { id } : {});
    if (id && count === 0)
      throw new NotFoundException('Notification not found');
  }

  purge(now: Date): Promise<number> {
    return this.repo.purge(new Date(now.getTime() - KEEP_DAYS * 86_400_000));
  }

  /** One line per thread until read: a busy thread does not flood the bell. */
  messagePosted(seniorId: string, authorId: string) {
    return this.safely('message', async () => {
      const [circle, author, companions] = await Promise.all([
        this.repo.circle(seniorId),
        this.repo.user(authorId),
        this.repo.threadCompanions(
          seniorId,
          new Date(Date.now() - COMPANION_WINDOW_MS),
        ),
      ]);
      const people = unique([
        ...(circle.circle?.members.map((m) => m.user) ?? []),
        ...companions,
      ]).filter((p) => p.id !== authorId);
      const already = await this.repo.withUnreadMessage(
        seniorId,
        people.map((p) => p.id),
      );
      await this.send(
        people.filter((p) => !already.has(p.id)),
        'MESSAGE',
        `Nouveau message de ${author.firstName} dans le fil de ${circle.firstName}`,
        seniorId,
      );
    });
  }

  messagesRead(seniorId: string, userId: string) {
    return this.safely('messages read', () =>
      this.repo.markRead(userId, { kind: 'MESSAGE', seniorId }),
    );
  }

  visitRequested(visitId: string) {
    return this.safely('visit requested', async () => {
      const v = await this.repo.visit(visitId);
      await this.send(
        [v.companion.user],
        'VISIT_REQUESTED',
        `Nouvelle demande de visite chez ${v.senior.firstName} le ${beninDate(v.scheduledStart)}`,
      );
    });
  }

  visitAnswered(visitId: string, accepted: boolean) {
    return this.safely('visit answered', async () => {
      const v = await this.repo.visit(visitId);
      const date = beninDate(v.scheduledStart);
      const who = v.companion.user.firstName;
      await this.send(
        await this.bookers(v),
        accepted ? 'VISIT_ACCEPTED' : 'VISIT_DECLINED',
        accepted
          ? `${who} a confirmé la visite du ${date}`
          : `${who} ne peut pas assurer la visite du ${date}`,
      );
    });
  }

  /** The other side: the family when the companion cancels, and back. */
  visitCancelled(visitId: string, byCompanion: boolean) {
    return this.safely('visit cancelled', async () => {
      const v = await this.repo.visit(visitId);
      await this.send(
        byCompanion ? await this.bookers(v) : [v.companion.user],
        'VISIT_CANCELLED',
        `La visite du ${beninDate(v.scheduledStart)} chez ${v.senior.firstName} est annulée`,
      );
    });
  }

  /** The report for the whole circle; an alert for relatives who see the signal. */
  visitDone(visitId: string, alerted: boolean) {
    return this.safely('visit done', async () => {
      const v = await this.repo.visit(visitId);
      const { circle, firstName } = await this.repo.circle(v.seniorId);
      const members = circle?.members ?? [];
      await this.send(
        members.map((m) => m.user),
        'REPORT_READY',
        `Le compte-rendu de la visite du ${beninDate(v.scheduledStart)} est prêt`,
        v.seniorId,
      );
      if (alerted)
        await this.send(
          members
            .filter((m) => m.canSeeWellbeing && m.role !== 'SENIOR')
            .map((m) => m.user),
          'WELLBEING_ALERT',
          `Une alerte a été signalée pour ${firstName}`,
          v.seniorId,
        );
    });
  }

  urgentRaised(seniorId: string, byUserId: string) {
    return this.safely('urgent', async () => {
      const [{ circle, firstName }, by] = await Promise.all([
        this.repo.circle(seniorId),
        this.repo.user(byUserId),
      ]);
      await this.send(
        (circle?.members ?? [])
          .map((m) => m.user)
          .filter((u) => u.id !== byUserId),
        'URGENT',
        `${by.firstName} a signalé une urgence pour ${firstName}`,
        seniorId,
      );
    });
  }

  fileSubmitted(companionProfileId: string) {
    return this.safely('file submitted', async () => {
      const [{ user }, team] = await Promise.all([
        this.repo.companionOwner(companionProfileId),
        this.repo.verifiers(),
      ]);
      await this.send(
        team,
        'VERIFICATION_PENDING',
        `Dossier de ${user.firstName} ${user.lastName.charAt(0).toUpperCase()}. prêt à vérifier`,
      );
    });
  }

  /** The circle's holder and whoever booked the visit. */
  private async bookers(
    v: Awaited<ReturnType<NotificationsRepository['visit']>>,
  ) {
    const ids = [
      ...new Set([v.senior.circle?.holderId, v.requestedBy].filter(Boolean)),
    ] as string[];
    return Promise.all(ids.map((id) => this.repo.user(id)));
  }

  private send(
    to: Recipient[],
    kind: NotificationKind,
    title: string,
    seniorId?: string,
  ) {
    const rows: NewNotification[] = unique(to).map((r) => ({
      userId: r.id,
      kind,
      title,
      link: linkFor(kind, r.role),
      seniorId,
    }));
    return this.repo.insert(rows);
  }

  private async safely(what: string, work: () => Promise<unknown>) {
    try {
      await work();
    } catch (e) {
      this.logger.warn(`${what}: ${(e as Error).message}`);
    }
  }
}

function unique<T extends { id: string }>(people: T[]): T[] {
  return [...new Map(people.map((p) => [p.id, p])).values()];
}
