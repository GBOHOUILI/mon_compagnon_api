# Lot 1a — Identité : implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Phone + SMS-code sign-in, `SUPER_ADMIN` with per-domain admin
permissions, mandatory TOTP for admins, field encryption and an append-only
audit log — the identity base every other lot-1 plan builds on.

**Architecture:** Existing tables move to the Postgres schema `identity`; the
audit log lives in `ops`. OTP and MFA are sub-folders of the `auth` module;
admin management is a new `admin` module; audit is a global `audit` module.
Encryption and phone normalisation are pure helpers in `src/core/`. No new
npm dependency: TOTP (RFC 6238) and AES-256-GCM use `node:crypto`; SMS goes
through an interface with a console/in-memory implementation until a provider
is chosen.

**Tech Stack:** NestJS 12, Prisma 7 (multi-schema), PostgreSQL 17, Vitest +
supertest, `node:crypto`.

**Spec:** `docs/specs/2026-12-04-domain-model-design.md` (sections 1, 2, 7 and
the `identity` / `AuditLog` part of section 8).

Lot 1 is split into one plan per sub-system, in this order: **1a identité**
(this plan), 1b accompagnement (care), 1c visites + signal précoce,
1d facturation (ledger, paiements, cagnotte, versements), 1e opérations
(notifications, messagerie, litiges, SOS, consentements).

## Global Constraints

- Conventions of the foundation plan still apply: module = controller /
  service / repository / module / dto; only repositories touch Prisma; ESM
  relative imports end in `.js`; tables and columns `snake_case` via `@map`;
  UUID ids; error body `{ statusCode, error, message, details?, path, timestamp }`.
- Every model and enum carries `@@schema("identity")` or `@@schema("ops")`.
- **No new dependency** in this plan.
- Phone numbers stored in E.164 (`01 97 00 00 00` → `+2290197000000`), unique.
- OTP: 6 digits, stored as HMAC-SHA256 with `OTP_PEPPER`, valid **5 minutes**,
  **5 attempts** max, **3 sends per phone per hour**.
- SMS text, exact: `Mon Compagnon : votre code est {code}. Il expire dans 5 minutes. Ne le communiquez à personne.`
- Email becomes optional; email + password login stays available.
- Roles: `FAMILY SENIOR COMPANION ADMIN SUPER_ADMIN`. Admin permissions:
  `OPS FINANCE ADS MODERATION SUPPORT`. `SUPER_ADMIN` has every permission and
  passes every `@Roles(Role.ADMIN)` check.
- **TOTP mandatory** for `ADMIN` and `SUPER_ADMIN`: without it, an admin may
  only call `/auth/me`, `/auth/logout`, `/auth/refresh` and `/auth/mfa/*`.
- `SUPER_ADMIN` accounts are created only by CLI, never by the API.
- Sensitive fields encrypted with AES-256-GCM, key `DATA_ENCRYPTION_KEY`
  (base64, 32 bytes) never stored in the database; columns suffixed `Enc`,
  type `Bytes`.
- Audit log is append-only: a trigger rejects `UPDATE` and `DELETE`.
- Comments in English, only on non-obvious decisions. Branch
  `feature/identity`, merge `--no-ff`, one commit per task.

## Review Focus

1. **Local phone formats** — `01 97 00 00 00`, `+229 01-97-00-00-00`,
   `00229 0197000000` must all become `+2290197000000`; garbage must be a 400,
   not a silent mismatch (tests in Task 2).
2. **OTP brute force by re-requesting** — asking for a new code must not
   reset the attempt budget beyond 3 codes × 5 attempts per hour; a correct
   code after 5 wrong ones is refused (Task 4).
3. **Account enumeration** — `/auth/otp/request` answers `202` with the same
   body whether the phone is known or not (Task 5).
4. **Admin without MFA after refresh** — refreshing a session must not turn
   an unverified admin session into a verified one, nor lose the verified
   flag (Task 7).
5. **Locking the platform out** — the last active `SUPER_ADMIN` cannot be
   suspended; revoking a permission takes effect on the next request, not
   after the 15-minute token expiry (Tasks 8 and 9).

---

### Task 1: Move tables to the `identity` schema

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_identity_schema/migration.sql`
- Modify: `test/app.ts` (`resetDatabase`)

**Interfaces:**
- Produces: datasource `schemas = ["identity", "ops"]`; every later model
  declares its schema.

- [ ] **Step 1:** Add `schemas = ["identity", "ops"]` to the `datasource`
  block and `@@schema("identity")` to `User`, `RefreshToken`, `Role`,
  `UserStatus`. (Multi-schema is GA since Prisma 6; if `prisma validate`
  asks for a preview flag, add `previewFeatures = ["multiSchema"]`.)
- [ ] **Step 2:** `pnpm prisma migrate dev --create-only --name identity_schema`,
  then rewrite the generated SQL so it **moves** instead of drop/create:
  `CREATE SCHEMA IF NOT EXISTS identity; CREATE SCHEMA IF NOT EXISTS ops;`
  then `ALTER TYPE "Role" SET SCHEMA identity;` (same for `UserStatus`) and
  `ALTER TABLE users SET SCHEMA identity;` (same for `refresh_tokens`).
- [ ] **Step 3:** Change `resetDatabase` to truncate every table of every
  non-system schema: `WHERE schemaname NOT IN ('pg_catalog', 'information_schema') AND tablename <> '_prisma_migrations'`,
  quoting `"schema"."table"`.
- [ ] **Step 4:** Run `pnpm prisma migrate dev && pnpm test && pnpm test:e2e`.
  Expected: all existing tests PASS unchanged.
- [ ] **Step 5:** Commit `chore: move identity tables to their own Postgres schema`.

### Task 2: Core helpers — phone normalisation and field cipher

**Files:**
- Create: `src/core/common/phone.ts`, `src/core/common/phone.spec.ts`
- Create: `src/core/crypto/field-cipher.ts`, `src/core/crypto/field-cipher.spec.ts`, `src/core/crypto/crypto.module.ts`
- Modify: `src/core/config/env.ts`, `.env.example`, `test/setup-e2e.ts`, `scripts/generate-keys.mjs`

**Interfaces:**
- Produces:
  - `normalizePhone(raw: string, defaultCountry = 'BJ'): string | null`
  - `IsPhone()` class-validator decorator + `@NormalizePhone()` transform
    (same pattern as `Trim`), invalid → 400 `phone must be a valid phone number`.
  - `FieldCipher` (global provider) `encrypt(plain: string): Uint8Array`,
    `decrypt(blob: Uint8Array): string`.
  - Env: `DATA_ENCRYPTION_KEY` (base64, must decode to 32 bytes),
    `OTP_PEPPER` (string ≥ 32 chars), `SMS_PROVIDER` (`console` | `memory`;
    `validateEnv` throws if `console`/`memory` in `production`).

- [ ] **Step 1: Write the failing tests**

```ts
describe('normalizePhone', () => {
  it.each([
    ['01 97 00 00 00', '+2290197000000'],
    ['+229 01-97-00-00-00', '+2290197000000'],
    ['00229 0197000000', '+2290197000000'],
    ['+33 6 12 34 56 78', '+33612345678'],
  ])('%s → %s', (raw, e164) => expect(normalizePhone(raw)).toBe(e164));
  it.each(['', 'abc', '12', '+229 97 00 00', '+0123456789'])(
    'rejects %s', (raw) => expect(normalizePhone(raw)).toBeNull());
});

describe('FieldCipher', () => {
  const cipher = new FieldCipher(randomBytes(32).toString('base64'));
  it('round-trips', () =>
    expect(cipher.decrypt(cipher.encrypt('Amlodipine 5 mg'))).toBe('Amlodipine 5 mg'));
  it('uses a fresh IV', () =>
    expect(Buffer.from(cipher.encrypt('x'))).not.toEqual(Buffer.from(cipher.encrypt('x'))));
  it('rejects tampering', () => {
    const blob = cipher.encrypt('x'); blob[blob.length - 1] ^= 1;
    expect(() => cipher.decrypt(blob)).toThrow();
  });
  it('rejects a key that is not 32 bytes', () =>
    expect(() => new FieldCipher(randomBytes(16).toString('base64'))).toThrow());
});
```

- [ ] **Step 2:** `pnpm test` — FAIL (modules missing).
- [ ] **Step 3:** Implement. Phone: strip spaces, dots, dashes, parentheses;
  `00` prefix → `+`; no `+` and `defaultCountry = 'BJ'` → `+229` prefix;
  result must match `^\+[1-9]\d{7,14}$`, and a `+229` number must have exactly
  10 national digits starting with `01` (Benin numbering since 2024). Cipher
  blob layout: `[version=1][12-byte IV][16-byte tag][ciphertext]`; the version
  byte lets a later key rotation coexist with old rows.
- [ ] **Step 4:** Add the env vars; `test/setup-e2e.ts` generates
  `DATA_ENCRYPTION_KEY` and `OTP_PEPPER` and sets `SMS_PROVIDER=memory`;
  `pnpm keys:generate` also writes the two secrets. `pnpm test` — PASS.
- [ ] **Step 5:** Commit `feat: add phone normalisation and field encryption helpers`.

### Task 3: Identity schema changes

**Files:**
- Modify: `prisma/schema.prisma`; Create: migration `<timestamp>_identity_v2`
- Modify: `src/modules/users/*` (service, repository, `NewUser`, `UserResponseDto`)
- Modify: `src/modules/auth/dto/register.dto.ts`, `src/cli/seed.ts`, `test/auth.e2e-spec.ts`, `README.md`

**Interfaces:**
- Produces (Prisma, `identity`):
  - `Role` + `SUPER_ADMIN`; `enum AdminPermission { OPS FINANCE ADS MODERATION SUPPORT }`
  - `User`: `email String? @unique`, `phone String @unique`,
    `phoneVerifiedAt DateTime?`, `countryCode String?`, `totpSecretEnc Bytes?`,
    `totpEnabledAt DateTime?`, `totpLastStep Int?`, `deletedAt DateTime?`
  - `RefreshToken.mfa Boolean @default(false)`
  - `AdminGrant { id, userId, permission, grantedBy, createdAt; @@unique([userId, permission]) }`
  - `OtpChallenge { id, phone, codeHash, attempts Int @default(0), expiresAt, consumedAt?, createdAt; @@index([phone, createdAt]) }`
- Produces (Prisma, `ops`): `AuditLog { id BigInt autoincrement, actorId?, action, entity, entityId?, ip?, metadata Json?, createdAt; @@index([entity, entityId]) }`
- Produces (code): `UsersService.findByPhone(phone: string): Promise<User | null>`;
  `NewUser.email?: string`, `NewUser.phone: string`, `NewUser.passwordHash?: string`
  (`User.passwordHash` becomes `String?`).

- [ ] **Step 1:** Edit the schema as above; `pnpm prisma migrate dev --create-only --name identity_v2`.
  Append to the SQL the append-only trigger:
  `CREATE FUNCTION ops.audit_log_immutable() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'audit_logs is append-only'; END $$ LANGUAGE plpgsql;`
  `CREATE TRIGGER audit_logs_immutable BEFORE UPDATE OR DELETE ON ops.audit_logs FOR EACH ROW EXECUTE FUNCTION ops.audit_log_immutable();`
  (TRUNCATE in tests is not affected.) The `phone NOT NULL` column fails on
  existing dev rows: no production data exists, so the README tells to run
  `pnpm prisma migrate reset` once.
- [ ] **Step 2: Write the failing e2e test** (in `test/auth.e2e-spec.ts`)

```ts
it('rejects UPDATE and DELETE on the audit log', async () => {
  const prisma = app.get(PrismaService);
  await prisma.$executeRaw`INSERT INTO ops.audit_logs (action, entity) VALUES ('test', 'none')`;
  await expect(prisma.$executeRaw`UPDATE ops.audit_logs SET action = 'x'`).rejects.toThrow(/append-only/);
  await expect(prisma.$executeRaw`DELETE FROM ops.audit_logs`).rejects.toThrow(/append-only/);
});
```

- [ ] **Step 3:** Adapt users module and DTOs: `RegisterDto` requires
  `phone` (`@NormalizePhone() @IsPhone()`), `email` and `password` optional
  (password required if email given); `UsersService.create` rejects a taken
  phone with 409 `Phone already registered`; `UserResponseDto` exposes
  `email: string | null`, `phone: string`, `countryCode`. `countryCode` is
  optional in `RegisterDto` (ISO alpha-2); when absent it is `BJ` for a `+229`
  phone, otherwise `null` (diaspora targeting reads it in lot 2). Seed: give each demo
  account a phone (`+2290190000001`…`04`) and add
  `superadmin@moncompagnon.bj` / `+2290190000099` with role `SUPER_ADMIN`.
  Existing e2e fixtures get a `phone`.
- [ ] **Step 4:** `pnpm prisma migrate reset --force && pnpm test && pnpm test:e2e` — PASS.
- [ ] **Step 5:** Commit `feat: phone-first users, admin grants, OTP and audit tables`.

### Task 4: OTP service

**Files:**
- Create: `src/modules/auth/otp/otp.service.ts`, `otp.repository.ts`, `otp.service.spec.ts`
- Create: `src/modules/auth/otp/sms.sender.ts` (interface, token, `ConsoleSmsSender`, `MemorySmsSender`)
- Modify: `src/modules/auth/auth.module.ts`

**Interfaces:**
- Consumes: `OtpChallenge` (Task 3), `OTP_PEPPER`, `SMS_PROVIDER` (Task 2).
- Produces:
  - `SMS_SENDER` token; `interface SmsSender { send(to: string, text: string): Promise<void> }`;
    `MemorySmsSender.lastCodeFor(phone: string): string | undefined` (test only).
  - `OtpService.request(phone: string): Promise<void>` — silently does nothing
    past 3 sends in the last hour.
  - `OtpService.verify(phone: string, code: string): Promise<boolean>` — checks
    only the most recent unconsumed, unexpired challenge; increments
    `attempts`; on success sets `consumedAt`.
  - Clock injected as `() => Date` (token `CLOCK`, default `() => new Date()`)
    so tests can move time.

- [ ] **Step 1: Write the failing tests** (repository faked in memory, clock controllable)

```ts
it('sends a 6-digit code with the exact text', async () => {
  await otp.request(PHONE);
  expect(sms.sent[0]).toEqual({ to: PHONE, text: expect.stringMatching(
    /^Mon Compagnon : votre code est \d{6}\. Il expire dans 5 minutes\. Ne le communiquez à personne\.$/) });
});
it('stores only a hash', async () => { await otp.request(PHONE);
  expect(repo.rows[0].codeHash).not.toContain(sms.lastCodeFor(PHONE)); });
it('accepts the right code once', async () => { await otp.request(PHONE); const c = sms.lastCodeFor(PHONE)!;
  expect(await otp.verify(PHONE, c)).toBe(true); expect(await otp.verify(PHONE, c)).toBe(false); });
it('expires after 5 minutes', async () => { await otp.request(PHONE); now += 5 * 60_000 + 1;
  expect(await otp.verify(PHONE, sms.lastCodeFor(PHONE)!)).toBe(false); });
it('refuses the right code after 5 wrong attempts', async () => {
  await otp.request(PHONE); for (let i = 0; i < 5; i++) await otp.verify(PHONE, '000000');
  expect(await otp.verify(PHONE, sms.lastCodeFor(PHONE)!)).toBe(false); });
it('sends at most 3 codes per hour', async () => {
  for (let i = 0; i < 4; i++) await otp.request(PHONE);
  expect(sms.sent).toHaveLength(3); now += 60 * 60_000 + 1; await otp.request(PHONE);
  expect(sms.sent).toHaveLength(4); });
it('ignores older codes once a new one is sent', async () => {
  await otp.request(PHONE); const old = sms.lastCodeFor(PHONE)!; await otp.request(PHONE);
  expect(await otp.verify(PHONE, old)).toBe(sms.lastCodeFor(PHONE) === old); });
```

- [ ] **Step 2:** `pnpm test` — FAIL.
- [ ] **Step 3:** Implement. Code from `crypto.randomInt(0, 1_000_000)` padded
  to 6 digits; hash `HMAC-SHA256(OTP_PEPPER, phone + ':' + code)`, compared
  with `timingSafeEqual`. `SMS_SENDER` provided by factory on `SMS_PROVIDER`.
- [ ] **Step 4:** `pnpm test` — PASS.
- [ ] **Step 5:** Commit `feat: add SMS one-time codes`.

### Task 5: Phone sign-up and sign-in endpoints

**Files:**
- Modify: `src/modules/auth/auth.controller.ts`, `auth.service.ts`, `dto/register.dto.ts`
- Create: `src/modules/auth/dto/otp-request.dto.ts`, `dto/otp-login.dto.ts`
- Create: `test/phone-auth.e2e-spec.ts`; Modify: `test/auth.e2e-spec.ts`

**Interfaces:**
- Consumes: `OtpService` (Task 4), `UsersService.findByPhone` (Task 3).
- Produces:
  - `POST /auth/otp/request` `{ phone }` → `202 { sent: true }`, `@Public`, `STRICT` throttle.
  - `POST /auth/register` `{ phone, code, firstName, lastName, role, email?, password? }` → `201` + session cookies; bad code → `401 Invalid or expired code`.
  - `POST /auth/otp/login` `{ phone, code, remember? }` → `200` + session; unknown phone or bad code → same `401 Invalid or expired code`.
  - `AuthService.registerWithPhone(dto, userAgent?)`, `AuthService.loginWithPhone(dto, userAgent?)`.
  - On success both set `phoneVerifiedAt`.

- [ ] **Step 1: Write the failing e2e tests**

```ts
it('request answers the same for known and unknown phones', async () => {
  const a = await post('/auth/otp/request', { phone: '+2290190000001' }).expect(202);
  const b = await post('/auth/otp/request', { phone: '+2290190000777' }).expect(202);
  expect(a.body).toEqual(b.body);
});
it('register → me with a phone code', async () => { /* request, read MemorySmsSender, register,
  expect 201, cookies set, GET /auth/me → phone '+2290197000000' and phoneVerifiedAt set */ });
it('register refuses a wrong code', /* 401 'Invalid or expired code', no user created */);
it('register with a taken phone is 409 only after a valid code', /* … */);
it('otp login for an unknown phone is 401, not 404', /* … */);
it('accepts local formats', /* request with '01 97 00 00 00', login with '+229 0197000000' → 200 */);
it('cannot self-register as ADMIN or SUPER_ADMIN', /* role 'SUPER_ADMIN' → 400 */);
```

- [ ] **Step 2:** `pnpm test:e2e` — FAIL.
- [ ] **Step 3:** Implement; get `MemorySmsSender` in tests via `app.get(SMS_SENDER)`.
  Email/password `/auth/login` keeps working for accounts that have a password.
- [ ] **Step 4:** `pnpm test:e2e` — PASS.
- [ ] **Step 5:** Commit `feat: sign up and sign in with a phone code`.

### Task 6: TOTP (RFC 6238)

**Files:**
- Create: `src/modules/auth/mfa/totp.ts`, `src/modules/auth/mfa/totp.spec.ts`

**Interfaces:**
- Produces:
  - `generateTotpSecret(): string` (20 random bytes, base32 RFC 4648, no padding)
  - `totpUri(secret: string, account: string): string` →
    `otpauth://totp/Mon%20Compagnon:{account}?secret={secret}&issuer=Mon%20Compagnon&algorithm=SHA1&digits=6&period=30`
  - `verifyTotp(secret: string, code: string, now: Date, lastStep: number | null): number | null`
    — accepts steps `t-1, t, t+1`, refuses a step `<= lastStep` (replay);
    returns the matched step or `null`.

- [ ] **Step 1: Write the failing tests** with the RFC 6238 SHA-1 vectors
  (secret ASCII `12345678901234567890`, 8 digits truncated to the last 6):

```ts
it.each([[59, '287082'], [1111111109, '081804'], [1234567890, '005924'], [2000000000, '279037']])(
  'RFC 6238 at %i', (t, code) =>
    expect(verifyTotp(RFC_SECRET_B32, code, new Date(t * 1000), null)).not.toBeNull());
it('accepts one step of drift', /* code of t-30s and t+30s accepted, t+60s refused */);
it('refuses a replayed step', () => {
  const step = verifyTotp(s, codeAt(now), now, null)!;
  expect(verifyTotp(s, codeAt(now), now, step)).toBeNull(); });
it('refuses non-6-digit input', () => expect(verifyTotp(s, '12345', now, null)).toBeNull());
```

- [ ] **Step 2:** `pnpm test` — FAIL.
- [ ] **Step 3:** Implement with `createHmac('sha1', key)`, dynamic truncation,
  `timingSafeEqual` on the 6-digit strings.
- [ ] **Step 4:** `pnpm test` — PASS.
- [ ] **Step 5:** Commit `feat: add RFC 6238 TOTP helpers`.

### Task 7: Mandatory MFA for admins

**Files:**
- Modify: `src/modules/auth/tokens/access-token.service.ts` (claim `mfa: boolean`)
- Modify: `src/modules/auth/tokens/refresh-token.service.ts` + repository (carry `mfa` through rotation)
- Modify: `src/modules/auth/auth.guard.ts`, `auth.service.ts`, `auth.controller.ts`, `auth.cookies.ts`
- Create: `src/modules/auth/mfa/mfa.service.ts`, `mfa.controller.ts`, `dto/mfa-code.dto.ts`, `mfa.service.spec.ts`
- Create: `src/core/common/auth/allow-without-mfa.decorator.ts`
- Create: `test/mfa.e2e-spec.ts`

**Interfaces:**
- Consumes: `verifyTotp`, `generateTotpSecret`, `totpUri` (Task 6), `FieldCipher` (Task 2).
- Produces:
  - `AccessClaims.mfa: boolean`; `IssuedRefreshToken.mfa: boolean`.
  - `@AllowWithoutMfa()` — on `/auth/me`, `/auth/logout`, `/auth/refresh`, `/auth/mfa/*`.
  - Guard: role `ADMIN`/`SUPER_ADMIN` with `mfa=false` → `403 MFA required`
    unless `@AllowWithoutMfa()`.
  - Email/password login of an admin **with** TOTP enabled → `200 { mfaRequired: true }`
    + cookie `mc_mfa` (JWT, `purpose: 'mfa'`, 5 min, path `/api/v1/auth/mfa`),
    no session cookies.
  - Admin **without** TOTP → session with `mfa=false`.
  - `POST /auth/mfa/setup` → `{ secret, otpauthUri }` (stores `totpSecretEnc`, not yet enabled; 409 if already enabled).
  - `POST /auth/mfa/enable` `{ code }` → sets `totpEnabledAt`, reissues session with `mfa=true`.
  - `POST /auth/mfa/verify` `{ code }` (`@Public`, reads `mc_mfa`) → session with `mfa=true`, clears `mc_mfa`.
  - Successful TOTP stores `totpLastStep`.
  - Phone-code login is refused for admins (`403 Use email and password`).

- [ ] **Step 1: Write the failing e2e tests**

```ts
it('admin without TOTP can only set it up', async () => {
  const agent = await loginAdmin();                       // email + password
  await agent.get('/api/v1/auth/me').expect(200);
  await agent.get(`/api/v1/users/${someId}`).expect(403, /MFA required/);
  const { body } = await agent.post('/api/v1/auth/mfa/setup').expect(201);
  await agent.post('/api/v1/auth/mfa/enable').send({ code: totpNow(body.secret) }).expect(200);
  await agent.get(`/api/v1/users/${someId}`).expect(200);
});
it('admin with TOTP gets a challenge, not a session', /* login → { mfaRequired: true }, no mc_access;
  /auth/me 401; /auth/mfa/verify with code → 200 and mc_access set */);
it('refresh keeps the verified flag', /* after verify, POST /auth/refresh, protected admin route still 200 */);
it('refresh does not verify an unverified session', /* admin without TOTP, refresh, still 403 MFA required */);
it('a replayed TOTP code is refused', /* same code twice on /mfa/verify → second 401 */);
it('family users are unaffected', /* FAMILY session reaches its routes with mfa=false */);
```

- [ ] **Step 2:** `pnpm test:e2e` — FAIL.
- [ ] **Step 3:** Implement; refresh rotation copies `mfa` from the consumed token.
- [ ] **Step 4:** `pnpm test && pnpm test:e2e` — PASS.
- [ ] **Step 5:** Commit `feat: require TOTP for admin sessions`.

### Task 8: Admin permissions

**Files:**
- Create: `src/modules/admin/admin-grants.repository.ts`, `src/modules/admin/admin-grants.service.ts`, `src/modules/admin/admin-grants.service.spec.ts`, `src/modules/admin/admin.module.ts`
- Create: `src/core/common/auth/permissions.decorator.ts`
- Modify: `src/modules/auth/auth.guard.ts`, `src/core/common/auth/current-user.decorator.ts`

**Interfaces:**
- Produces:
  - `@RequirePermission(...perms: AdminPermission[])` — implies `@Roles(Role.ADMIN)`.
  - `AdminGrantsService.has(userId: string, role: Role, perm: AdminPermission): Promise<boolean>`
    (`SUPER_ADMIN` → always true; `ADMIN` → grant row exists; others → false).
  - `AdminGrantsService.list(userId: string): Promise<AdminPermission[]>`,
    `replace(userId: string, perms: AdminPermission[], by: string): Promise<void>`.
  - Guard: `@Roles(Role.ADMIN)` also admits `SUPER_ADMIN`; permissions are read
    from the database on every request (no claim in the JWT).

- [ ] **Step 1: Write the failing tests** (unit on the service + e2e on a test-only route
  or on `GET /users/:id` once it carries `@RequirePermission(AdminPermission.SUPPORT)`)

```ts
it('super admin has every permission', /* has(id, SUPER_ADMIN, FINANCE) === true, no rows */);
it('admin needs the grant', /* false, then replace([FINANCE]) → true for FINANCE, false for ADS */);
it('revocation applies on the next request', /* e2e: SUPPORT admin reads /users/:id 200;
  super admin replaces grants with []; same session → 403 */);
it('non-admin roles never pass', /* FAMILY → false */);
```

- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** `pnpm test && pnpm test:e2e` — PASS.
- [ ] **Step 5:** Commit `feat: add per-domain admin permissions`.

### Task 9: Audit log, admin management and super-admin CLI

**Files:**
- Create: `src/modules/audit/audit.service.ts`, `audit.repository.ts`, `audit.module.ts` (global)
- Create: `src/modules/admin/admin.controller.ts`, `admin.service.ts`, `dto/create-admin.dto.ts`, `dto/set-permissions.dto.ts`, `dto/set-status.dto.ts`
- Create: `src/cli/create-super-admin.ts`; Modify: `package.json` (script `admin:create-super`), `README.md`
- Create: `test/admin.e2e-spec.ts`

**Interfaces:**
- Consumes: `AdminGrantsService` (Task 8), `UsersService` (Task 3).
- Produces:
  - `AuditService.record(entry: { actorId: string | null; action: string; entity: string; entityId?: string; ip?: string; metadata?: Record<string, unknown> }): Promise<void>`
    — later plans call it for health-data reads and manual money moves.
  - `POST /admin/admins` (`SUPER_ADMIN`) `{ email, phone, firstName, lastName, password, permissions[] }` → 201, role `ADMIN`.
  - `GET /admin/admins` (`SUPER_ADMIN`) → admins with permissions and `mfaEnabled`.
  - `PUT /admin/admins/:id/permissions` (`SUPER_ADMIN`) `{ permissions[] }` → 204.
  - `PATCH /admin/users/:id/status` (`SUPPORT`) `{ status: 'ACTIVE' | 'SUSPENDED' }` → 204;
    suspension also revokes all the user's refresh tokens.
  - `GET /admin/audit?entity&entityId&cursor` (`SUPER_ADMIN`) → 50 per page, newest first.
  - Actions recorded: `admin.create`, `admin.permissions.replace`, `user.status.change`, `auth.mfa.enable`.
  - CLI: `pnpm admin:create-super -- --email … --phone … --first-name … --last-name …`, password read from stdin.

- [ ] **Step 1: Write the failing e2e tests**

```ts
it('super admin creates an admin with permissions, audited', /* 201; GET /admin/admins lists FINANCE;
  GET /admin/audit has action 'admin.create' with actorId = super admin */);
it('an ADMIN cannot create admins or read the audit', /* 403 on both */);
it('SUPPORT suspends a user and kills their sessions', /* user's refresh → 403 */);
it('the last active SUPER_ADMIN cannot be suspended', /* 409 'Cannot suspend the last super admin' */);
it('API cannot create a SUPER_ADMIN', /* body role ignored / 400 */);
```

- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** `pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e` — PASS.
- [ ] **Step 5:** Update README (phone sign-in, admin MFA, CLI, `migrate reset`
  note, new env vars). Commit `feat: admin management, audit log and super-admin CLI`.
- [ ] **Step 6:** Merge `feature/identity` into `main` with `--no-ff`.
