# Lot 1c — Visites, signal précoce et affiliation : implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Families book visits within their plan, companions accept them,
check in and file a report with the early wellbeing signal, the rules raise
alerts; every account gets a referral code captured at sign-up. No money
moves yet (lot 1d).

**Architecture:** New Postgres schemas `visits` and `growth`; `ops` gains
`consents` and `platform_settings`. Modules: `plans` (plans,
subscriptions), `visits` (booking, companion side, cancellation, completion),
`wellbeing` (checks, rules, alerts), `consents`, `settings`, `referrals`.
`CircleAccess` (1b) stays the only gate to a senior. Double booking is
refused by Postgres exclusion constraints, not by a read-then-write check.

**Tech Stack:** NestJS 12, Prisma 7, PostgreSQL 17 (`btree_gist`), Vitest +
supertest; front Next 14 (repo `Mon Companon Web`).

**Spec:** `docs/specs/2026-12-04-domain-model-design.md` — sections 4
(visits, wellbeing), 5 bis (affiliation), 7, and the `visits` / `ops` parts of
section 8. Builds on 1b (`main`).

## Global Constraints

- Every 1a/1b constraint still applies: controller/service/repository/
  module/dto per domain, only repositories touch Prisma, `.js` imports, one
  commit per task, no Claude attribution in commits, no new dependency.
- Schemas: `visits` (Plan, Subscription, Visit, VisitCredit, VisitReport,
  WellbeingCheck, WellbeingAlert), `ops` (Consent, PlatformSetting),
  `growth` (ReferralProgram, ReferralCode, Referral, ReferralReward).
  Migrations via `prisma migrate diff`, then `pnpm prisma generate`.
- Times stored in UTC. Bénin is UTC+1 without DST: availability slots
  (minutes, local) are compared with `LOCAL_OFFSET_MIN = 60`.
- Encrypted with `FieldCipher`: report text, wellbeing note, senior address
  shown to the companion.
- Outsiders of a circle get **404 `Senior not found`** / **404 `Visit not
  found`**, never 403.
- Settings (`PlatformSetting`, defaults in code, editable by `SUPER_ADMIN`):
  `lateCancelHours` 24, `lateCancelFeeXof` 2 500,
  `lateCancelCompanionShareXof` 1 500, `visitCreditDays` 90,
  `visitMinLeadHours` 12, `visitMaxAheadDays` 60, `checkInEarlyMinutes` 30.
- Pilot plans (seeded, revisable in the cost rework): `STANDARD_2026`
  22 000 FCFA, 4 visits of 120 min, companion 2 500/visit, no history;
  `PREMIUM_2026` 35 000 FCFA, 6 visits, 2 500/visit, history + trend alerts.
  A plan's price never changes: a new plan is created instead.
- Wellbeing indicators `appetite mood mobility memory home medsStock`,
  1 (bad) … 3 (good), CHECK in the migration. Exists only with an active
  `WELLBEING` consent for the senior.
- Alert rules: `URGENT` (box ticked), `SHARP_DROP` (−2 from previous check),
  `TWO_DROPS` (lower than previous, which was lower than the one before).
  One alert per indicator per check, `SHARP_DROP` first. Families: `URGENT`
  always; trend alerts only with a plan that has `wellbeingHistory`; never to
  a member with `canSeeWellbeing=false`. `OPS` sees all.
- Affiliation: one sponsor per person, forever; one level only; an unknown
  or inactive code never blocks sign-up. Rewards are **modelled only**: no
  qualification, reward or payout code in this lot.
- Audit: `health.wellbeing.read`, `visit.report.read`, `visit.cancelled.late`,
  `settings.updated`, `plan.created`, `subscription.activated`.
- Branches `feature/visits` (API) and `feature/visits` (web) from `main`,
  merge `--no-ff`.

## Out of this lot

Payment of plans, extra visits and late fees, renewal of periods, referral
qualification and rewards (1d); notifications, SOS, disputes, `NO_SHOW`
handling, visit photos and reviews (1e).

## Review Focus

1. **Two bookings on the same slot at the same time** — two families (or two
   tabs) booking the same companion: one 201, one 409, never two visits
   (Task 5).
2. **Using more visits than the plan** — included visits counted per period,
   late-cancelled ones still counted, credits used once: the 5th Standard
   request without credit gets 409 (Tasks 5, 7).
3. **A companion acting on someone else's visit** — accept, check in or
   complete a visit assigned to another companion: 404 (Task 6, 8).
4. **Wellbeing seen by the wrong person** — member with
   `canSeeWellbeing=false`, Standard family asking for history, companion
   reading past checks: refused (Task 9).
5. **Self-referral and second sponsor** — own code at sign-up is impossible,
   but a second `?ref` on a later sign-up, or a referral attached after
   registration, must not replace the first sponsor (Task 10).

---

### Task 1: Schemas `visits`, `growth`, consents and settings

**Files:** Modify `prisma/schema.prisma`; create migration `<ts>_visits`.

**Interfaces — produces (Prisma):**
- `identity`: `Role` gains `AFFILIATE`; `AdminPermission` gains `MARKETING`.
- `visits`:
  - `enum SubscriptionStatus { PENDING ACTIVE HOLDER_CALLED SUSPENDED CANCELLED }`
    (`PENDING`: chosen, not paid yet; activated by `FINANCE` until 1d).
  - `enum VisitKind { INCLUDED EXTRA }`,
    `enum VisitStatus { PLANNED CONFIRMED IN_PROGRESS DONE CANCELLED NO_SHOW }`
  - `Plan { id, code @unique, name, priceXof, visitsIncluded, visitMinutes @default(120), companionFeeXof, wellbeingHistory @default(false), active @default(true), createdAt }`
  - `Subscription { id, seniorId @unique, circleId, planId, status @default(PENDING), currentPeriodStart?, currentPeriodEnd?, activatedBy?, createdAt, updatedAt }`
  - `Visit { id, seniorId, companionId (CompanionProfile.id), subscriptionId?, kind, status @default(PLANNED), scheduledStart, scheduledEnd, activity?, requestedBy, checkInAt?, checkOutAt?, cancelledBy?, cancelReason?, lateCancelFeeXof?, lateCancelCompanionShareXof?, createdAt, updatedAt }`, indexes `[companionId, scheduledStart]`, `[seniorId, scheduledStart]`
  - `VisitCredit { id, circleId, sourceVisitId @unique, usedByVisitId? @unique, expiresAt, createdAt }`
  - `VisitReport { id, visitId @unique, textEnc Bytes, createdAt }`
  - `WellbeingCheck { id, visitId @unique, seniorId, appetite, mood, mobility, memory, home, medsStock, urgent @default(false), noteEnc Bytes?, createdAt }`, index `[seniorId, createdAt]`
  - `enum AlertRule { URGENT TWO_DROPS SHARP_DROP }`, `enum AlertStatus { OPEN ACKNOWLEDGED RESOLVED }`
  - `WellbeingAlert { id, seniorId, checkId, indicator?, rule, status @default(OPEN), handledBy?, resolutionNote?, createdAt, updatedAt }`
- `ops`: `enum ConsentType { PHOTOS WELLBEING AD_TARGETING MARKETING_PIXEL SENIOR_PURCHASES }`,
  `Consent { id, subjectId, type, grantedBy, grantedAt, revokedAt? }` index `[subjectId, type]`;
  `PlatformSetting { key @id, value Json, updatedBy, updatedAt }`.
- `growth`:
  - `enum ReferralCodeKind { PERSONAL CAMPAIGN }`,
    `enum ReferralStatus { PENDING QUALIFIED REWARDED REJECTED }`,
    `enum RewardKind { CREDIT CASH }`,
    `enum RewardStatus { HELD AVAILABLE PAID CANCELLED }`,
    `enum QualifyRule { FIRST_PAID_VISIT COMPANION_VISITS }`
  - `ReferralProgram { id, code @unique, referrerRole Role, referredRole Role, rewardKind, referrerRewardXof Int @default(0), referredDiscountXof Int @default(0), commissionPercent Int?, commissionMonths Int?, qualifyRule, qualifyCount Int @default(1), holdDays @default(14), monthlyCapPerReferrer Int, active @default(true), createdAt }`
  - `ReferralCode { id, code @unique, kind, ownerId? @unique (User), label?, active @default(true), createdBy?, createdAt }`
  - `Referral { id, codeId, referrerId? (User), referredId @unique (User), status @default(PENDING), rejectReason?, ipHash?, qualifiedAt?, createdAt }` index `[referrerId]`
  - `ReferralReward { id, referralId, beneficiaryId, programId, kind, amountXof, status @default(HELD), availableAt?, ledgerTransactionId? @db.Uuid, payoutId? @db.Uuid, approvedBy?, createdAt }` (filled in 1d)

**Hand-written SQL appended to the migration:**
- `CREATE EXTENSION IF NOT EXISTS btree_gist;`
- CHECKs: indicators `BETWEEN 1 AND 3`; `scheduled_end > scheduled_start`;
  `price_xof >= 0`, `visits_included >= 0`, `companion_fee_xof >= 0`;
  `commission_percent BETWEEN 0 AND 100`; referral code `~ '^[A-Z0-9-]{4,24}$'`;
  `referrer_id <> referred_id`.
- Exclusion constraints on `visits.visits`, `WHERE status IN ('PLANNED','CONFIRMED','IN_PROGRESS')`:
  `EXCLUDE USING gist (companion_id WITH =, tstzrange(scheduled_start, scheduled_end) WITH &&)`
  and the same on `senior_id`.

- [ ] **Step 1:** Write the models, generate the migration, append the SQL.
- [ ] **Step 2:** `pnpm prisma migrate reset --force` on the test DB, then `pnpm prisma generate && pnpm typecheck`.
  Expected: migration applies, typecheck clean.
- [ ] **Step 3:** Commit `feat: visits, consents, settings and referral schemas`.

### Task 2: Platform settings

**Files:** `src/modules/settings/{settings.module,settings.service,settings.repository,settings.controller}.ts`, `dto/update-settings.dto.ts`; test `test/settings.e2e-spec.ts`, `src/modules/settings/settings.service.spec.ts`.

**Interfaces — produces:**
- `SETTING_DEFAULTS` (values from Global Constraints), `type SettingKey = keyof typeof SETTING_DEFAULTS`.
- `SettingsService.get<K extends SettingKey>(key: K): Promise<number>` (stored value or default); `all(): Promise<Record<SettingKey, number>>`; `update(values: Partial<Record<SettingKey, number>>, actorId)`.
- `GET /api/v1/admin/settings`, `PUT /api/v1/admin/settings` — `SUPER_ADMIN` only; module `@Global()`.

- [ ] **Step 1: Tests** — unit: `get('lateCancelFeeXof')` → 2500 with an empty table, stored value wins. e2e: super admin PUT `{ lateCancelFeeXof: 3000 }` → GET shows 3000 and audit `settings.updated`; ADMIN with every permission → 403; unknown key or negative value → 400.
- [ ] **Step 2:** Run, expect FAIL (module missing).
- [ ] **Step 3:** Implement. Values are non-negative integers; the DTO lists every key as optional `@IsInt() @Min(0)`.
- [ ] **Step 4:** Run, expect PASS. Commit `feat: platform settings editable by the super admin`.

### Task 3: Plans and subscriptions

**Files:** `src/modules/plans/{plans.module,plans.controller,plans.service,plans.repository,subscriptions.controller,subscriptions.service,subscriptions.repository}.ts`, dtos; `src/modules/admin/plans.controller.ts`; test `test/plans.e2e-spec.ts`.

**Interfaces — produces:**
- `GET /plans` (public, active plans, sorted by price).
- `POST /admin/plans` (`SUPER_ADMIN`, creates; code `^[A-Z0-9_]{3,40}$`), `PATCH /admin/plans/:id { active }` — no other field is editable.
- `PUT /seniors/:seniorId/subscription { planCode }` (holder): creates or replaces a `PENDING` subscription; changing an `ACTIVE` one → 409 `Change of plan comes with billing`.
- `GET /seniors/:seniorId/subscription` (any active member): plan, status, period, `visitsUsed`, `visitsLeft`, `credits` (unused, unexpired).
- `POST /admin/subscriptions/:id/activate` (`FINANCE`): `PENDING` → `ACTIVE`, period now → +1 calendar month, audit `subscription.activated`.
- `SubscriptionsService.usage(seniorId): Promise<{ subscription, plan, used: number, left: number, credits: VisitCredit[] } | null>` — consumed by Task 5.
  `used` = `INCLUDED` visits whose `scheduledStart` is in the period and whose status is not `CANCELLED`, **plus** late-cancelled ones (`lateCancelFeeXof IS NOT NULL`).

- [ ] **Step 1: Tests** — public list hides inactive plans; holder picks `STANDARD_2026` → PENDING, member → 403, outsider → 404; FINANCE activates → usage `{ used: 0, left: 4 }`; OPS cannot activate (403); PATCH price → 400 (`forbidNonWhitelisted`).
- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: plans and subscriptions (activated by finance until billing)`.

### Task 4: Consents

**Files:** `src/modules/consents/{consents.module,consents.service,consents.repository,consents.controller}.ts`; test `test/consents.e2e-spec.ts`.

**Interfaces — produces:**
- `ConsentsService.isActive(subjectId: string, type: ConsentType): Promise<boolean>`.
- `GET /seniors/:seniorId/consents` (members), `PUT /seniors/:seniorId/consents/:type` (grant), `DELETE …/:type` (revoke, sets `revokedAt`). Grant/revoke: holder or the senior's own account (`CircleRole.SENIOR`). Only `WELLBEING` and `PHOTOS` accepted in this lot (others 400).

- [ ] **Step 1: Tests** — holder grants WELLBEING → `isActive` true; second grant is idempotent (one active row); senior account revokes → false; member → 403; outsider → 404; `AD_TARGETING` → 400.
- [ ] **Step 2–4:** FAIL, implement, PASS. Commit `feat: wellbeing and photo consents per senior`.

### Task 5: Booking a visit (family side)

**Files:** `src/modules/visits/{visits.module,visits.controller,visits.service,visits.repository,booking.rules.ts}.ts`, dtos; tests `src/modules/visits/booking.rules.spec.ts`, `test/visits-booking.e2e-spec.ts`.

**Interfaces:**
- Consumes: `CircleAccess.require`, `SubscriptionsService.usage`, `SettingsService.get`, `CompanionsRepository` (verified profile + slots).
- Produces:
  - `fitsAvailability(start: Date, end: Date, slots: {weekday,startMin,endMin}[]): boolean` (pure, local time = UTC + 60 min, visit must sit inside one slot, same local day).
  - `POST /seniors/:seniorId/visits { companionId, start, activity? }` (holder or member) → 201 visit; `end = start + plan.visitMinutes`.
  - `GET /seniors/:seniorId/visits?from&to` (any active member, senior account included): visits with companion first name + masked phone, status, kind.
  - `VisitsRepository` maps Postgres `23P01` (exclusion) to `ConflictException('Slot already taken')`.

**Rules, in order:** subscription `ACTIVE` (else 409 `No active subscription`); companion `VERIFIED` (else 404 `Companion not found`); `start` ≥ now + `visitMinLeadHours` and ≤ now + `visitMaxAheadDays` (else 400); inside availability (else 409 `Outside companion availability`); kind: included left → `INCLUDED`; else oldest unexpired credit → `INCLUDED` and set `usedByVisitId` in the same transaction; else 409 `No visit left this period` (`EXTRA` arrives with payment in 1d).

- [ ] **Step 1: Unit tests** for `fitsAvailability`: slot Monday 540–720 (9h–12h local); visit Monday 08:00Z–10:00Z (9h–11h local) fits; 10:30Z–12:30Z does not; Sunday-to-Monday crossing does not.
- [ ] **Step 2: e2e tests** — happy path 201 INCLUDED; 5th Standard booking → 409; with one credit the 5th → 201 and the credit is used; unverified companion → 404; outside availability → 409; 2 h ahead → 400; **two parallel requests for the same companion slot** (`Promise.all`) → exactly one 201, one 409; same senior, two companions, overlapping → 409; outsider → 404; senior account can list but `POST` → 403.
- [ ] **Step 3:** Run, expect FAIL. **Step 4:** Implement. **Step 5:** PASS.
- [ ] **Step 6:** Commit `feat: families book visits within their plan`.

### Task 6: Companion side — missions, accept, decline, check-in

**Files:** `src/modules/visits/missions.controller.ts`, `missions.service.ts`; test `test/visits-missions.e2e-spec.ts`.

**Interfaces — produces:**
- `GET /companions/me/visits?from&to`: own visits; senior first name, district; **address (decrypted) only for `CONFIRMED`/`IN_PROGRESS`**.
- `POST /visits/:id/accept` (`PLANNED` → `CONFIRMED`), `POST /visits/:id/decline { reason }` (`PLANNED` → `CANCELLED`, `cancelledBy` = companion user, frees the included visit or the credit: `usedByVisitId = null`).
- `POST /visits/:id/check-in`: `CONFIRMED` → `IN_PROGRESS`, `checkInAt = now`, allowed from `start − checkInEarlyMinutes` to `end`.
- A visit not assigned to the caller → 404 `Visit not found`; a wrong status → 409.

- [ ] **Step 1: Tests** — list hides address on PLANNED, shows it after accept; accept twice → 409; another companion accepts → 404; decline frees the visit (`usage.left` back to 4) and a used credit; check-in 2 h early → 409, at start → 200.
- [ ] **Step 2–4:** FAIL, implement, PASS. Commit `feat: companions accept, decline and check in`.

### Task 7: Cancellation by the family

**Files:** `src/modules/visits/visits.service.ts` (`cancel`), controller route; test `test/visits-cancel.e2e-spec.ts`.

**Interfaces — produces:** `POST /visits/:id/cancel { reason }` (holder or member of the senior's circle) on `PLANNED` or `CONFIRMED`; companion cancelling a confirmed visit uses the same route (no fee, no credit, frees the visit).

**Late rule:** family cancels a `CONFIRMED` visit less than `lateCancelHours` before start → `lateCancelFeeXof` and `lateCancelCompanionShareXof` copied from settings onto the visit (charged in 1d), audit `visit.cancelled.late`, and a `VisitCredit` (`expiresAt = now + visitCreditDays`) for an `INCLUDED` visit. The cancelled visit keeps counting in `usage.used`. A `PLANNED` visit (not yet accepted) or one cancelled earlier → no fee, no credit, not counted.

- [ ] **Step 1: Tests** — early cancel: no fee, `left` back; late cancel (visit created then `scheduledStart` moved to now + 3 h through Prisma): fee 2 500 / 1 500, credit expiring in 90 days, `left` unchanged; credit then usable (Task 5 path); `DONE` visit → 409; outsider → 404.
- [ ] **Step 2–4:** FAIL, implement, PASS. Commit `feat: visit cancellation, late fee and visit credit`.

### Task 8: Completing a visit — report and wellbeing check

**Files:** `src/modules/visits/missions.service.ts` (`complete`), `src/modules/wellbeing/{wellbeing.module,wellbeing.repository}.ts`, dto `complete-visit.dto.ts`; test `test/visits-complete.e2e-spec.ts`.

**Interfaces:**
- Consumes: `ConsentsService.isActive`, `FieldCipher`.
- Produces:
  - `POST /visits/:id/complete { report: string (20–4000), wellbeing?: { appetite, mood, mobility, memory, home, medsStock (1–3), urgent: boolean, note?: string ≤1000 } }` by the assigned companion on `IN_PROGRESS` → `DONE`, `checkOutAt = now`; report, check and alerts (Task 9) written in **one transaction**.
  - With an active `WELLBEING` consent `wellbeing` is required (400 `Wellbeing check required`); without it, given → 400 `No wellbeing consent`.
  - `GET /visits/:id/report` (active circle members): report text, check-in/out times; audit `visit.report.read`.
  - `WellbeingRepository.lastChecks(seniorId, n): Promise<WellbeingCheck[]>` — consumed by Task 9.

- [ ] **Step 1: Tests** — complete with consent + check → DONE, report readable by a member, encrypted in DB (`textEnc` does not contain the plain text); without check while consented → 400 and visit still `IN_PROGRESS`; indicator 4 → 400; complete a `CONFIRMED` visit → 409; another companion → 404.
- [ ] **Step 2–4:** FAIL, implement, PASS. Commit `feat: visit report and wellbeing check at check-out`.

### Task 9: Wellbeing rules, access and alerts

**Files:** `src/modules/wellbeing/{alert.rules.ts,wellbeing.service.ts,wellbeing.controller.ts}`, `src/modules/admin/alerts.controller.ts`; tests `src/modules/wellbeing/alert.rules.spec.ts`, `test/wellbeing.e2e-spec.ts`.

**Interfaces — produces:**
- `evaluateAlerts(current: Scores & { urgent: boolean }, previous: Scores[]): { rule: AlertRule; indicator: Indicator | null }[]` — `previous` newest first; pure.
- Called inside Task 8's transaction.
- `GET /seniors/:seniorId/wellbeing`: latest check for every plan; with `wellbeingHistory` the last 20. Member with `canSeeWellbeing=false` → 403; audit `health.wellbeing.read`.
- `GET /seniors/:seniorId/alerts`: `URGENT` always, trend alerts only with `wellbeingHistory`; same `canSeeWellbeing` rule. `POST /alerts/:id/acknowledge` (such a member or `OPS`).
- `GET /admin/alerts?status` and `POST /admin/alerts/:id/resolve { note }` (`OPS`).

- [ ] **Step 1: Unit tests** for `evaluateAlerts`: urgent → one `URGENT` with null indicator; mood 3→1 → `SHARP_DROP mood`; appetite 3→2→1 → `TWO_DROPS appetite` (not `SHARP_DROP`, −1 each time); 3→3 → nothing; first check ever → only `URGENT` if ticked; 3→1 after 3 → `SHARP_DROP` only (one alert per indicator).
- [ ] **Step 2: e2e** — Standard family: latest only, sees `URGENT`, not `TWO_DROPS`; Premium: history + trend alerts; `canSeeWellbeing=false` → 403; companion calling the senior's wellbeing → 404; OPS lists and resolves; family acknowledge → `ACKNOWLEDGED`.
- [ ] **Step 3–5:** FAIL, implement, PASS. Commit `feat: early wellbeing signal rules and alerts`.

### Task 10: Referral codes and sign-up capture

**Files:** `src/modules/referrals/{referrals.module,referrals.service,referrals.repository,referrals.controller}.ts`, `src/modules/admin/referrals.controller.ts`; modify `src/modules/auth/dto/register.dto.ts` (+ `referralCode?`), `auth.service.ts`, `SELF_SERVICE_ROLES` (+ `AFFILIATE`); tests `src/modules/referrals/referrals.service.spec.ts`, `test/referrals.e2e-spec.ts`.

**Interfaces — produces:**
- `personalCode(firstName: string, random: () => number): string` — first name without accents, uppercase, letters only, 6 max (`X` if empty), then 2 digits; retried on unique violation.
- `ReferralsService.ensureCode(userId): Promise<ReferralCode>`; `attach(referredId, code, ip?): Promise<void>` — silently ignores unknown/inactive codes, the user's own code, and anyone already referred (`referredId` unique: insert `ON CONFLICT DO NOTHING`); stores `sha256(ip)`.
- `AuthService.register` calls `attach` after creating the user; a failure there is logged, never fails the sign-up.
- `GET /referrals/me` (any non-admin role): `{ code, link: FRONT_ORIGIN + '/?ref=' + code, referrals: [{ firstName, lastInitial, role, status, createdAt }] }`.
- `MARKETING`: `POST /admin/referral-codes { code, label }` (campaign), `GET /admin/referral-codes` (with referral counts), `PATCH /admin/referral-codes/:id { active }`; `POST /admin/referral-programs`, `GET`, `PATCH :id { active }` (no other field editable).

- [ ] **Step 1: Unit tests** — `personalCode('Nadège', () => 0.07)` → `NADEGE07`; `'Éloïse-Marie'` → `ELOISE` + 2 digits; `''` → `X` + 2 digits.
- [ ] **Step 2: e2e** — A gets a code; B registers with it → A's list shows B `PENDING`; C registers with B's code, then `attach(C, A's code)` → C keeps B as sponsor; A cannot attach to themself; unknown code → 201 sign-up, no referral; lowercase code accepted; `AFFILIATE` self-registers and gets a code; ADMIN without `MARKETING` → 403 on campaign codes; campaign code `EGLISE-AKPAKPA` attaches with `referrerId` null.
- [ ] **Step 3–5:** FAIL, implement, PASS. Commit `feat: referral codes for every account, captured at sign-up`.

### Task 11: Seed, README, full suite

**Files:** `src/cli/seed.ts`, `README.md`.

- [ ] **Step 1:** Seed (idempotent): both pilot plans; Mme Adjovi's subscription `ACTIVE` on `STANDARD_2026`; `WELLBEING` consent; Julienne's availability Mon–Fri 9h–13h; one `DONE` visit with report and check, one `CONFIRMED` next week; personal codes for the demo accounts; one inactive example program per role pair (`FAMILY→FAMILY CREDIT`, `COMPANION→COMPANION CASH`, `AFFILIATE→FAMILY CASH` commission) with amounts 0, flagged « à fixer ».
- [ ] **Step 2:** README: section Visites & signal précoce, section Parrainage, new settings and permissions.
- [ ] **Step 3:** `pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e`. Expected: all green.
- [ ] **Step 4:** Commit `chore: visits and referral demo data, docs`.

---

## Front (`Mon Companon Web`, branch `feature/visits`)

Same pattern as the 1b connection: `serverApi` / `clientApi`, `useAction`,
contract types in `lib/api/contract.ts`, mocks deleted as each screen is
connected. Verified in the browser against the API (front on 3100).

### Task 12: Family — plan, booking, reports, wellbeing

- `proche/seniors`: choose a plan (`PUT subscription`), status « en attente de paiement » until activation, usage `x / 4 visites`, credits; WELLBEING consent switch (holder).
- `proche/calendrier`: verified companions' slots, booking form, cancel button with a warning when inside 24 h (« amende de 2 500 FCFA, visite gardée en crédit »).
- `proche/comptes-rendus`: reports + latest check; history and trend alerts shown only when the plan allows it, otherwise a short Premium mention.
- Alert banner with acknowledge.
- Delete mocks `visits` (family part).
- Commit `feat: families book visits and read reports`.

### Task 13: Companion and senior

- `accompagnant/missions`: requests (accept / decline with reason), upcoming with address, check-in button in the window.
- `accompagnant/compte-rendu`: report + 6 indicators (3 choices each, large buttons) + « urgent » + note; hidden when no consent.
- `senior/visites`: upcoming and past visits.
- Delete mocks `missions`, `visits` (senior part).
- Commit `feat: companions run visits from their phone`.

### Task 14: Referral everywhere

- `middleware.ts`: `?ref=CODE` on any page → cookie `mc_ref` (30 days, `SameSite=Lax`), first value kept.
- `RegisterForm`: sends `referralCode` from the cookie; role `AFFILIATE` (« Partenaire ») offered.
- `SPACE_OF.AFFILIATE = '/partenaire'`; new space `/partenaire`: code, copy link, WhatsApp share, list of people brought.
- Card « Parrainer un proche » in the family, senior and companion dashboards (`GET /referrals/me`).
- Admin with `MARKETING`: campaign codes list and creation.
- Commit `feat: referral links and partner space`.

### Task 15: Merge

- Both repos: full checks (`pnpm lint typecheck test test:e2e` API; `pnpm lint typecheck build` web), browser run of: book → accept → check-in → report → alert seen by the family; sign-up through `?ref=`.
- Merge `--no-ff` into `main`, push.
