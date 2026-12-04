import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/core/bootstrap.js';
import { PrismaService } from '../src/core/prisma/prisma.service.js';
import {
  type MemorySmsSender,
  SMS_SENDER,
} from '../src/modules/auth/otp/sms.sender.js';

export async function createTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleRef.createNestApplication();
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

/** Asks the API for an SMS code and reads it from the in-memory sender. */
export async function smsCode(
  app: INestApplication,
  phone: string,
): Promise<string> {
  await request(app.getHttpServer())
    .post('/api/v1/auth/otp/request')
    .send({ phone })
    .expect(202);
  const code = app.get<MemorySmsSender>(SMS_SENDER).lastCodeFor(phone);
  if (!code) throw new Error(`No SMS code sent to ${phone}`);
  return code;
}
