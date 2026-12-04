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
