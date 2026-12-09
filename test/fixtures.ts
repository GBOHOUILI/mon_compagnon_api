import type { NotificationKind } from '../src/generated/prisma/client.js';
import type { INestApplication } from '@nestjs/common';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import type { CircleRole } from '../src/generated/prisma/client.js';
import { signUp } from './app.js';

export const STANDARD = {
  code: 'STANDARD_2026',
  name: 'Standard',
  priceXof: 22000,
  visitsIncluded: 4,
  visitMinutes: 120,
  companionFeeXof: 2500,
  wellbeingHistory: false,
};
export const PREMIUM = {
  code: 'PREMIUM_2026',
  name: 'Premium',
  priceXof: 35000,
  visitsIncluded: 6,
  visitMinutes: 120,
  companionFeeXof: 2500,
  wellbeingHistory: true,
};

export function seedPlans(app: INestApplication) {
  return app
    .get(PrismaService)
    .plan.createMany({ data: [STANDARD, PREMIUM], skipDuplicates: true });
}

/** A holder with a senior profile; `add` puts another account in the circle. */
export async function familyCircle(app: INestApplication) {
  const prisma = app.get(PrismaService);
  const holder = await signUp(app, 'FAMILY', 'Nadège');
  const { body: senior } = await holder.agent
    .post('/api/v1/seniors')
    .send({ firstName: 'Afiavi', lastName: 'Adjovi', city: 'Cotonou' })
    .expect(201);
  const { id: circleId } = await prisma.careCircle.findUniqueOrThrow({
    where: { seniorId: senior.id as string },
  });
  const add = async (
    role: CircleRole,
    userRole: 'FAMILY' | 'SENIOR' = 'FAMILY',
    canSeeWellbeing = true,
  ) => {
    const user = await signUp(app, userRole);
    await prisma.circleMember.create({
      data: { circleId, userId: user.id, role, canSeeWellbeing },
    });
    if (role === 'SENIOR')
      await prisma.seniorProfile.update({
        where: { id: senior.id as string },
        data: { userId: user.id },
      });
    return user;
  };
  return { holder, seniorId: senior.id as string, circleId, add, prisma };
}

/** A verified companion available every day from 7:00 to 19:00 (Bénin time). */
export async function verifiedCompanion(
  app: INestApplication,
  firstName = 'Julienne',
) {
  const user = await signUp(app, 'COMPANION', firstName);
  const profile = await app.get(PrismaService).companionProfile.create({
    data: {
      userId: user.id,
      city: 'Cotonou',
      languages: ['fr', 'fon'],
      verificationStatus: 'VERIFIED',
      verifiedAt: new Date(),
      availability: {
        create: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
          weekday,
          startMin: 7 * 60,
          endMin: 19 * 60,
        })),
      },
    },
  });
  return { ...user, companionId: profile.id };
}

/** An ACTIVE subscription whose period started yesterday. */
export async function activeSubscription(
  app: INestApplication,
  seniorId: string,
  circleId: string,
  planCode = 'STANDARD_2026',
) {
  const prisma = app.get(PrismaService);
  const plan = await prisma.plan.findUniqueOrThrow({
    where: { code: planCode },
  });
  const start = new Date(Date.now() - 86_400_000);
  return prisma.subscription.create({
    data: {
      seniorId,
      circleId,
      planId: plan.id,
      status: 'ACTIVE',
      currentPeriodStart: start,
      currentPeriodEnd: new Date(start.getTime() + 30 * 86_400_000),
    },
  });
}

/** `daysAhead` days from today at `hour`:00 Bénin time (UTC+1), as ISO. */
export function localSlot(daysAhead: number, hour = 9): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysAhead);
  d.setUTCHours(hour - 1, 0, 0, 0);
  return d.toISOString();
}

/** Circle + verified companion + active Standard subscription. */
export async function bookingSetup(app: INestApplication, planCode?: string) {
  await seedPlans(app);
  const circle = await familyCircle(app);
  const companion = await verifiedCompanion(app);
  await activeSubscription(app, circle.seniorId, circle.circleId, planCode);
  const book = (
    start: string,
    agent = circle.holder.agent,
    companionId = companion.companionId,
  ) =>
    agent
      .post(`/api/v1/seniors/${circle.seniorId}/visits`)
      .send({ companionId, start });
  return { ...circle, companion, book };
}

export const GOOD = {
  appetite: 3,
  mood: 3,
  mobility: 3,
  memory: 3,
  home: 3,
  medsStock: 3,
  urgent: false,
};

/** A booked visit, accepted and checked in (start moved to now). */
export async function visitInProgress(
  s: Awaited<ReturnType<typeof bookingSetup>>,
  daysAhead = 2,
) {
  const { body: visit } = await s.book(localSlot(daysAhead)).expect(201);
  await s.companion.agent.post(`/api/v1/visits/${visit.id}/accept`).expect(200);
  const start = new Date(Date.now() - 10 * 60_000 - daysAhead * 1000);
  await s.prisma.visit.update({
    where: { id: visit.id },
    data: {
      scheduledStart: start,
      scheduledEnd: new Date(start.getTime() + 7.2e6),
    },
  });
  await s.companion.agent
    .post(`/api/v1/visits/${visit.id}/check-in`)
    .expect(200);
  return visit as { id: string };
}

/** The bell lines of one kind, oldest first, with the recipient's phone. */
export async function bell(app: INestApplication, kind: NotificationKind) {
  const prisma = app.get(PrismaService);
  const rows = await prisma.notification.findMany({
    where: { kind },
    orderBy: { createdAt: 'asc' },
  });
  const users = await prisma.user.findMany({
    where: { id: { in: rows.map((r) => r.userId) } },
    select: { id: true, phone: true },
  });
  const phone = new Map(users.map((u) => [u.id, u.phone]));
  return rows.map((r) => ({
    to: phone.get(r.userId) ?? '',
    title: r.title,
    link: r.link,
    emailed: r.emailStatus !== null,
  }));
}

export async function clearBell(app: INestApplication) {
  await app.get(PrismaService).notification.deleteMany();
}
