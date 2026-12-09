import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as argon2 from 'argon2';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/core/bootstrap.js';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import type { AdminPermission, Role } from '../src/generated/prisma/client.js';
import { AdminGrantsService } from '../src/modules/admin/admin-grants.service.js';
import { totpCode } from '../src/modules/auth/mfa/totp.js';
import {
  type MemoryWhatsAppChannel,
  WHATSAPP_CHANNEL,
} from '../src/modules/auth/otp/whatsapp.channel.js';
import {
  type MemorySmsSender,
  SMS_SENDER,
} from '../src/modules/auth/otp/sms.sender.js';

export async function createTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  // Raw bodies, as in main.ts: webhooks check signatures on the exact bytes.
  const app = moduleRef.createNestApplication({ rawBody: true });
  configureApp(app);
  // A listening server lets a test build one request while awaiting another.
  await app.listen(0);
  return app;
}

/** Empties every table of every domain schema (order-independent thanks to CASCADE). */
export async function resetDatabase(app: INestApplication) {
  const prisma = app.get(PrismaService);
  const tables = await prisma.$queryRaw<
    { schemaname: string; tablename: string }[]
  >`
    SELECT schemaname, tablename FROM pg_tables
    WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
      AND tablename <> '_prisma_migrations'`;
  if (tables.length === 0) return;
  const list = tables
    .map((t) => `"${t.schemaname}"."${t.tablename}"`)
    .join(', ');
  await prisma.$executeRawUnsafe(`TRUNCATE ${list} CASCADE`);
}

/** Asks the API for a login code and reads it from the in-memory channel used. */
export async function loginCode(
  app: INestApplication,
  phone: string,
): Promise<string> {
  const { body } = await request(app.getHttpServer())
    .post('/api/v1/auth/otp/request')
    .send({ phone })
    .expect(202);
  const code =
    body.channel === 'WHATSAPP'
      ? app.get<MemoryWhatsAppChannel>(WHATSAPP_CHANNEL).lastCodeFor(phone)
      : app.get<MemorySmsSender>(SMS_SENDER).lastCodeFor(phone);
  if (!code) throw new Error(`No login code sent to ${phone}`);
  return code;
}

export const ADMIN_PASSWORD = 'admin-password-123';

/** Creates an admin directly in the database (the API never self-registers one). */
export async function createAdmin(
  app: INestApplication,
  overrides: Partial<{ email: string; phone: string; role: Role }> = {},
) {
  return app.get(PrismaService).user.create({
    data: {
      email: 'equipe@example.com',
      phone: '+2290190000004',
      firstName: 'Équipe',
      lastName: 'Cotonou',
      role: 'ADMIN',
      passwordHash: await argon2.hash(ADMIN_PASSWORD, {
        type: argon2.argon2id,
      }),
      ...overrides,
    },
  });
}

let phoneCounter = 0;

/** Registers a user by phone code and returns a signed-in agent with the user's id. */
export async function signUp(
  app: INestApplication,
  role: 'FAMILY' | 'SENIOR' | 'COMPANION',
  firstName = role.toLowerCase(),
) {
  phoneCounter += 1;
  const phone = `+22901${String(70000000 + phoneCounter).padStart(8, '0')}`;
  const agent = request.agent(app.getHttpServer());
  const res = await agent
    .post('/api/v1/auth/register')
    .send({
      phone,
      code: await loginCode(app, phone),
      firstName,
      lastName: 'Test',
      role,
    })
    .expect(201);
  return { agent, id: res.body.id as string, phone };
}

let adminCounter = 0;

/** Creates an admin with the given permissions, signed in with TOTP enabled. */
export async function adminAgent(
  app: INestApplication,
  permissions: AdminPermission[],
  role: 'ADMIN' | 'SUPER_ADMIN' = 'ADMIN',
) {
  adminCounter += 1;
  const email = `ops${adminCounter}@example.com`;
  const admin = await createAdmin(app, {
    email,
    phone: `+22901${String(60000000 + adminCounter).padStart(8, '0')}`,
    role,
  });
  await app.get(AdminGrantsService).replace(admin.id, permissions, admin.id);
  const agent = request.agent(app.getHttpServer());
  await agent
    .post('/api/v1/auth/login')
    .send({ email, password: ADMIN_PASSWORD })
    .expect(200);
  const { body } = await agent.post('/api/v1/auth/mfa/setup').expect(201);
  await agent
    .post('/api/v1/auth/mfa/enable')
    .send({ code: totpCode(body.secret, new Date()) })
    .expect(200);
  return { agent, id: admin.id };
}
