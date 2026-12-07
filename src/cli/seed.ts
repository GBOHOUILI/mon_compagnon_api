import { NestFactory } from '@nestjs/core';
import * as argon2 from 'argon2';
import { AppModule } from '../app.module.js';
import { LedgerService } from '../modules/ledger/ledger.service.js';
import { FieldCipher } from '../core/crypto/field-cipher.js';
import { PrismaService } from '../core/prisma/prisma.service.js';
import { Role } from '../generated/prisma/client.js';
import { ReferralsService } from '../modules/referrals/referrals.service.js';
import { UsersService } from '../modules/users/users.service.js';

// Demo accounts mirroring the front's mock data. Idempotent.
const app = await NestFactory.createApplicationContext(AppModule, {
  logger: ['error'],
});
const users = app.get(UsersService);
const passwordHash = await argon2.hash(
  process.env.SEED_PASSWORD ?? 'MonCompagnon2026!',
  {
    type: argon2.argon2id,
  },
);
const people = [
  {
    email: 'nadege@moncompagnon.bj',
    phone: '+2290190000001',
    firstName: 'Nadège',
    lastName: 'K.',
    role: Role.FAMILY,
  },
  {
    email: 'mme.adjovi@moncompagnon.bj',
    phone: '+2290190000002',
    firstName: 'Mme',
    lastName: 'Adjovi',
    role: Role.SENIOR,
  },
  {
    email: 'julienne@moncompagnon.bj',
    phone: '+2290190000003',
    firstName: 'Julienne',
    lastName: 'A.',
    role: Role.COMPANION,
  },
  {
    email: 'equipe@moncompagnon.bj',
    phone: '+2290190000004',
    firstName: 'Équipe',
    lastName: 'Cotonou',
    role: Role.ADMIN,
  },
  {
    email: 'superadmin@moncompagnon.bj',
    phone: '+2290190000099',
    firstName: 'Super',
    lastName: 'Admin',
    role: Role.SUPER_ADMIN,
  },
];
for (const person of people) await users.ensure({ ...person, passwordHash });
console.log(`Seeded ${people.length} demo accounts`);

// Care demo: Mme Adjovi's circle (Nadège holder) and Julienne verified.
const prisma = app.get(PrismaService);
const cipher = app.get(FieldCipher);
const byPhone = (phone: string) =>
  prisma.user.findUniqueOrThrow({ where: { phone } });
const nadege = await byPhone('+2290190000001');
const adjovi = await byPhone('+2290190000002');
const julienne = await byPhone('+2290190000003');

if (
  !(await prisma.seniorProfile.findUnique({ where: { userId: adjovi.id } }))
) {
  await prisma.seniorProfile.create({
    data: {
      userId: adjovi.id,
      firstName: 'Afiavi',
      lastName: 'Adjovi',
      birthYear: 1948,
      city: 'Cotonou',
      district: 'Akpakpa',
      interests: 'Lecture du journal, thé au gingembre, musique afrobeat',
      allergiesEnc: cipher.encrypt('Arachide'),
      notesEnc: cipher.encrypt(
        "Se fatigue en fin d'après-midi, préfère les visites en matinée.",
      ),
      emergencyName: 'Nadège (fille)',
      emergencyPhone: '+2290197000000',
      circle: {
        create: {
          holderId: nadege.id,
          members: {
            create: [
              { userId: nadege.id, role: 'HOLDER' },
              { userId: adjovi.id, role: 'SENIOR' },
            ],
          },
        },
      },
      medications: {
        create: [
          {
            nameEnc: cipher.encrypt('Amlodipine 5 mg'),
            instructionsEnc: cipher.encrypt('Un comprimé le matin'),
            times: ['08:00'],
          },
          {
            nameEnc: cipher.encrypt('Metformine 500 mg'),
            instructionsEnc: cipher.encrypt('Pendant le repas'),
            times: ['12:30', '19:30'],
          },
        ],
      },
    },
  });
}

if (
  !(await prisma.companionProfile.findUnique({
    where: { userId: julienne.id },
  }))
) {
  await prisma.companionProfile.create({
    data: {
      userId: julienne.id,
      city: 'Cotonou',
      district: 'Fidjrossè',
      languages: ['fr', 'fon'],
      bio: 'Aide-soignante, 6 ans auprès de personnes âgées.',
      verificationStatus: 'VERIFIED',
      verifiedAt: new Date(),
      availability: {
        create: [1, 2, 3, 4, 5].map((weekday) => ({
          weekday,
          startMin: 8 * 60,
          endMin: 12 * 60,
        })),
      },
    },
  });
}
console.log('Seeded care demo data');

// Visits demo: the 2026 grid (2 h visits, companion paid 4 000 a visit), an
// active Essentiel subscription, one finished visit and one confirmed next week.
for (const plan of [
  {
    code: 'ESSENTIEL_2026',
    name: 'Essentiel',
    priceXof: 35000,
    visitsIncluded: 4,
    companionFeeXof: 4000,
    wellbeingHistory: false,
  },
  {
    code: 'CONFORT_2026',
    name: 'Confort',
    priceXof: 65000,
    visitsIncluded: 8,
    companionFeeXof: 4000,
    wellbeingHistory: true,
  },
  {
    code: 'SERENITE_2026',
    name: 'Sérénité',
    priceXof: 90000,
    visitsIncluded: 12,
    companionFeeXof: 4000,
    wellbeingHistory: true,
  },
])
  await prisma.plan.upsert({
    where: { code: plan.code },
    create: plan,
    update: {},
  });
// The first pilot grid is no longer sold; its subscribers keep their plan.
await prisma.plan.updateMany({
  where: { code: { in: ['STANDARD_2026', 'PREMIUM_2026'] } },
  data: { active: false },
});

const senior = await prisma.seniorProfile.findUniqueOrThrow({
  where: { userId: adjovi.id },
  include: { circle: true },
});
const companion = await prisma.companionProfile.findUniqueOrThrow({
  where: { userId: julienne.id },
});
const DAY = 86_400_000;
/** A weekday at 9:00 Bénin time (8:00 UTC), `days` from today. */
const at9 = (days: number) => {
  const d = new Date(Date.now() + days * DAY);
  while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  d.setUTCHours(8, 0, 0, 0);
  return d;
};
if (
  !(await prisma.subscription.findUnique({ where: { seniorId: senior.id } }))
) {
  const essentiel = await prisma.plan.findUniqueOrThrow({
    where: { code: 'ESSENTIEL_2026' },
  });
  const start = new Date(Date.now() - 10 * DAY);
  const sub = await prisma.subscription.create({
    data: {
      seniorId: senior.id,
      circleId: senior.circle!.id,
      planId: essentiel.id,
      status: 'ACTIVE',
      currentPeriodStart: start,
      currentPeriodEnd: new Date(start.getTime() + 30 * DAY),
      activatedBy: nadege.id,
    },
  });
  await prisma.consent.create({
    data: { subjectId: senior.id, type: 'WELLBEING', grantedBy: nadege.id },
  });
  const done = at9(-7);
  const visit = (start: Date) => ({
    seniorId: senior.id,
    companionId: companion.id,
    subscriptionId: sub.id,
    kind: 'INCLUDED' as const,
    requestedBy: nadege.id,
    scheduledStart: start,
    scheduledEnd: new Date(start.getTime() + 2 * 3_600_000),
  });
  await prisma.visit.create({
    data: {
      ...visit(done),
      status: 'DONE',
      activity: 'Promenade et lecture du journal',
      checkInAt: done,
      checkOutAt: new Date(done.getTime() + 2 * 3_600_000),
      report: {
        create: {
          textEnc: cipher.encrypt(
            'Maman était en forme. Nous avons lu le journal et marché jusqu’au marché. Elle a bien mangé.',
          ),
        },
      },
      wellbeingCheck: {
        create: {
          seniorId: senior.id,
          appetite: 3,
          mood: 3,
          mobility: 2,
          memory: 3,
          home: 3,
          medsStock: 2,
          noteEnc: cipher.encrypt('Penser à racheter la Metformine.'),
        },
      },
    },
  });
  await prisma.visit.create({
    data: { ...visit(at9(7)), status: 'CONFIRMED', activity: 'Thé et musique' },
  });
}

// Billing demo: the current period was paid with 22 000 FCFA of cash
// recorded by the team, moved through the pot like any payment.
const demoSub = await prisma.subscription.findUniqueOrThrow({
  where: { seniorId: senior.id },
});
if (
  !(await prisma.billingCycle.count({ where: { subscriptionId: demoSub.id } }))
) {
  const account = async (
    type: 'CIRCLE_POT' | 'PSP_CLEARING' | 'PLATFORM_REVENUE',
    ownerId: string | null,
  ) =>
    (await prisma.ledgerAccount.findFirst({ where: { type, ownerId } })) ??
    (await prisma.ledgerAccount.create({ data: { type, ownerId } }));
  const pot = await account('CIRCLE_POT', senior.circle!.id);
  const clearing = await account('PSP_CLEARING', null);
  const revenue = await account('PLATFORM_REVENUE', null);
  const paidAt = demoSub.currentPeriodStart ?? new Date();
  await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.create({
      data: {
        payerId: nadege.id,
        circleId: senior.circle!.id,
        purpose: 'POT_CONTRIBUTION',
        amountXof: 22000,
        provider: 'MANUAL',
        idempotencyKey: `seed-${demoSub.id}`,
        status: 'SUCCEEDED',
        note: 'Démo : espèces reçues à Cotonou',
        confirmedAt: paidAt,
      },
    });
    await tx.ledgerTransaction.create({
      data: {
        kind: 'CONTRIBUTION',
        referenceId: payment.id,
        entries: {
          create: [
            { accountId: pot.id, amountXof: 22000 },
            { accountId: clearing.id, amountXof: -22000 },
          ],
        },
      },
    });
    const cycle = await tx.billingCycle.create({
      data: {
        subscriptionId: demoSub.id,
        amountDueXof: 22000,
        dueAt: paidAt,
        status: 'PAID',
        settledAt: paidAt,
      },
    });
    await tx.ledgerTransaction.create({
      data: {
        kind: 'RENEWAL',
        referenceId: cycle.id,
        entries: {
          create: [
            { accountId: pot.id, amountXof: -22000 },
            { accountId: revenue.id, amountXof: 22000 },
          ],
        },
      },
    });
  });
}
console.log('Seeded billing demo data');

// Payout demo: Julienne has a (fictional) Mobile Money number, and every
// finished visit is owed to her like a visit finished through the API.
if (!companion.momoNumberEnc)
  await prisma.companionProfile.update({
    where: { id: companion.id },
    data: {
      momoNumberEnc: cipher.encrypt('+2290197000003'),
      momoOperator: 'MTN',
    },
  });
const ledger = app.get(LedgerService);
const finished = await prisma.visit.findMany({
  where: { companionId: companion.id, status: 'DONE' },
  include: { subscription: { include: { plan: true } } },
});
for (const v of finished) {
  const feeXof = v.subscription?.plan.companionFeeXof ?? 0;
  const posted = await prisma.ledgerTransaction.findUnique({
    where: { kind_referenceId: { kind: 'VISIT_EARNED', referenceId: v.id } },
  });
  if (feeXof > 0 && !posted)
    await ledger.post({
      kind: 'VISIT_EARNED',
      referenceId: v.id,
      entries: [
        { account: { type: 'PLATFORM_REVENUE' }, amountXof: -feeXof },
        {
          account: { type: 'COMPANION_PAYABLE', ownerId: companion.id },
          amountXof: feeXof,
        },
      ],
    });
}
console.log('Seeded payout demo data');

// Referral demo: personal codes, and one inactive program per pair with
// amounts left at 0 until the cost rework fixes them.
const referrals = app.get(ReferralsService);
for (const user of [nadege, adjovi, julienne])
  await referrals.ensureCode(user.id, user.firstName);
// Anyone brings a family or a senior with their code: 10 % of each of the
// first three paid months, and 10 % off the first month for who they bring.
for (const [code, referredRole] of [
  ['PROMO_FAMILY_2026', Role.FAMILY],
  ['PROMO_SENIOR_2026', Role.SENIOR],
] as const)
  await prisma.referralProgram.upsert({
    where: { code },
    create: {
      code,
      referrerRole: Role.AFFILIATE,
      referredRole,
      rewardKind: 'CASH',
      qualifyRule: 'FIRST_PAYMENT',
      commissionPercent: 10,
      commissionMonths: 3,
      referredDiscountPercent: 10,
      monthlyCapPerReferrer: 0,
    },
    update: {},
  });
await prisma.referralProgram.updateMany({
  where: {
    code: {
      in: [
        'FAMILY_FAMILY_2026',
        'COMPANION_COMPANION_2026',
        'AFFILIATE_FAMILY_2026',
      ],
    },
  },
  data: { active: false },
});
console.log('Seeded visits and referral demo data');
await app.close();
