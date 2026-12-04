import { NestFactory } from '@nestjs/core';
import * as argon2 from 'argon2';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { AppModule } from '../app.module.js';
import { normalizePhone } from '../core/common/phone.js';
import { Role } from '../generated/prisma/client.js';
import { AuditService } from '../modules/audit/audit.service.js';
import { UsersService } from '../modules/users/users.service.js';

// Usage: pnpm admin:create-super -- --email … --phone … --first-name … --last-name …
// The password is read from stdin so it never lands in the shell history.
// The API itself never creates a SUPER_ADMIN.
const { values } = parseArgs({
  // pnpm 10 forwards a literal `--` to the script.
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: {
    email: { type: 'string' },
    phone: { type: 'string' },
    'first-name': { type: 'string' },
    'last-name': { type: 'string' },
  },
});
const phone = normalizePhone(values.phone ?? '');
if (!values.email || !phone || !values['first-name'] || !values['last-name']) {
  console.error(
    'Usage: pnpm admin:create-super -- --email <email> --phone <phone> --first-name <first> --last-name <last>',
  );
  process.exit(1);
}

const rl = createInterface({ input: process.stdin, output: process.stderr });
const password = (await rl.question('Password (12+ characters): ')).trim();
rl.close();
if (password.length < 12) {
  console.error('Password too short');
  process.exit(1);
}

const app = await NestFactory.createApplicationContext(AppModule, {
  logger: ['error'],
});
const user = await app.get(UsersService).create({
  email: values.email,
  phone,
  firstName: values['first-name'],
  lastName: values['last-name'],
  role: Role.SUPER_ADMIN,
  passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
});
await app.get(AuditService).record({
  actorId: null,
  action: 'admin.create',
  entity: 'user',
  entityId: user.id,
  metadata: { role: Role.SUPER_ADMIN, via: 'cli' },
});
console.log(`Super admin ${user.email} created. Sign in and set up TOTP.`);
await app.close();
