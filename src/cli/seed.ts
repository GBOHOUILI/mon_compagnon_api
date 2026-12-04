import { NestFactory } from '@nestjs/core';
import * as argon2 from 'argon2';
import { AppModule } from '../app.module.js';
import { FieldCipher } from '../core/crypto/field-cipher.js';
import { PrismaService } from '../core/prisma/prisma.service.js';
import { Role } from '../generated/prisma/client.js';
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
await app.close();
