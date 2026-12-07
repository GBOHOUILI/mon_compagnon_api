# Lot 1d-2 — Payouts and referral rewards — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every finished visit becomes a debt to the companion, finance settles debts weekly by hand with a traced Mobile Money transfer, and referrals produce their rewards (credit, bonus, commission) after qualification and a hold.

**Architecture:** A new `payouts` module (schema `billing`) reads debts from the ledger of lot 1d-1 and moves a `Payout` through `DRAFT → APPROVED → SENT | FAILED`; the `PAYOUT` posting is written in the transaction that marks it sent. Referral rewards live in the `referrals` module: a scheduled, replayable tick qualifies referrals, creates rewards, and releases them into the ledger. No payment provider is called: money leaves by hand.

**Tech Stack:** NestJS 12 (ESM, `.js` imports), Prisma 7 multi-schema, pg-boss (already installed), Vitest + supertest; Next 14 front.

**Spec:** `docs/specs/2026-12-07-lot1d2-payouts-design.md` (parent: `docs/specs/2026-12-04-domain-model-design.md`).

## Global Constraints

- Earlier constraints still apply: controller/service/repository/module/dto per domain, only repositories touch Prisma, `.js` imports, comments in English on non-obvious decisions only, amounts are integer XOF, **no new dependency**, **no Claude attribution in commits**, one commit per task.
- Ledger rules of lot 1d-1: balanced postings through `LedgerService.postIn(tx, posting)`, a balance is a sum of entries, `(kind, referenceId)` unique, money posted in the transaction of the event that causes it. Debts (`COMPANION_PAYABLE`, `AFFILIATE_PAYABLE`) grow with positive entries; `MARKETING_EXPENSE` and `PSP_CLEARING` take the counterparts.
- Posting kinds and references: `VISIT_EARNED` (visit id), `PAYOUT` (payout id), `REFERRAL_REWARD` (reward id).
- Companion pay per finished visit = `plan.companionFeeXof` of the visit's subscription, for `INCLUDED` and `EXTRA` alike. No hold on visits.
- `COMPANION_PAYABLE` is owned by the **companion profile id**; `AFFILIATE_PAYABLE` by the **affiliate's user id**.
- Payout statuses: `DRAFT → APPROVED → SENT`, or `APPROVED → FAILED`. One open payout (`DRAFT` or `APPROVED`) per debt account. `SENT` requires an operator reference, unique across payouts. `FAILED` posts nothing.
- Weekly generation: Monday 06:00 Bénin time = cron `0 5 * * 1` (UTC); finance can also generate by hand; generating twice creates nothing twice; a `DRAFT` is recalculated to the current balance, an `APPROVED` payout never changes.
- Settings added (defaults): `payoutMinXof` **0**, `rewardAutoApproveMaxXof` **0** (0 = every reward waits for a `MARKETING` approval).
- Referral rules: qualification `FIRST_PAID_VISIT` (the referred's circle has a `PAID` cycle and a `DONE` visit) or `COMPANION_VISITS` (referred companion `VERIFIED` with `qualifyCount` `DONE` visits). "The referred's circle" = the circle the referred holds, or the circle whose senior is the referred. Rejections: `Same circle`, `Monthly cap reached` (qualified referrals of the referrer in the Bénin calendar month ≥ `monthlyCapPerReferrer`). Hold = `program.holdDays`.
- Rewards by beneficiary: family/senior referrer → `CREDIT` of `referrerRewardXof` into the pot of the circle they hold, else the first circle they belong to (no circle → stays `HELD`); companion referrer → `CASH` into `COMPANION_PAYABLE`; program with `commissionPercent` → no fixed amount, one `CASH` reward of ⌊cycle amount × percent ÷ 100⌋ per `PAID` cycle of the referred's circle, for the first `commissionMonths` cycles; campaign code (no owner) → no referrer reward. Welcome discount `referredDiscountXof` > 0 → `CREDIT` into the referred's circle pot when the referred holder chooses their first plan, once per referral, no hold.
- SMS text (French, exact): `Mon Compagnon : votre versement de {amount} FCFA a été envoyé sur votre Mobile Money. Référence : {ref}.`
- Audit actions: `payout.approved`, `payout.sent`, `payout.failed`, `referral.qualified`, `referral.rejected`, `reward.approved`, `reward.cancelled`.
- Permissions: payouts and finance figures `FINANCE`; rewards `MARKETING`.
- Branches `feature/payouts` in both repos, from `main`; merge `--no-ff`.

## Out of this lot

Automatic disbursement through a provider, clawback of a paid reward, disputes, PDF receipts, tax on bonuses, the deferred minors of lot 1d-1, Dependabot alerts.

## Review Focus

1. **A debt paid twice** — `sent` called twice, or two `generate` at the same time: one payout per account, one `PAYOUT` posting, the second `sent` gets 409 (Task 3).
2. **One operator reference on two payouts** — 409 `Operator reference already used`, nothing posted (Task 3).
3. **The reward tick running twice** (two pods, or re-run after a crash) — one reward per referral, one commission per cycle (Task 4).
4. **A reward released early or without approval** — before `availableAt`, or above `rewardAutoApproveMaxXof` without approval: no posting, status stays `HELD` (Task 5).
5. **A payout for someone with no usable number** — no Mobile Money number, or number changed after approval: no draft without a number; an approved payout keeps the number it was approved with (Task 3).

---

### Task 1: Schema — payouts, payout accounts, reward source

**Files:** Modify `prisma/schema.prisma`, `src/modules/settings/settings.defaults.ts`, `src/modules/settings/dto/update-settings.dto.ts`; create migration `<ts>_payouts`.

**Interfaces — produces:**
- `enum LedgerAccountType` gains `AFFILIATE_PAYABLE`, `MARKETING_EXPENSE`.
- `enum PayoutStatus { DRAFT APPROVED SENT FAILED }` (schema `billing`).
- `model Payout` (`billing.payouts`): `id`, `payeeId` (User, Restrict), `accountType LedgerAccountType`, `accountOwnerId` uuid, `amountXof`, `status` default `DRAFT`, `momoNumberEnc Bytes`, `momoOperator String`, `operatorRef String? @unique`, `approvedBy String?`, `sentBy String?`, `failureNote String?`, `approvedAt`, `sentAt` nullable, `createdAt`, `updatedAt`; index `[status, createdAt]`.
- `model PayoutAccount` (`billing.payout_accounts`): `userId` uuid `@id` (User, Restrict), `momoNumberEnc Bytes`, `momoOperator String`, `updatedAt`.
- `enum RewardType { REFERRER WELCOME COMMISSION }` (schema `growth`); `ReferralReward` gains `type RewardType`, `sourceId String @db.Uuid`, `cancelReason String?`, `@@unique([referralId, type, sourceId])`. (`payoutId`, `approvedBy`, `availableAt`, `ledgerTransactionId` already exist.)
- Settings `payoutMinXof: 0`, `rewardAutoApproveMaxXof: 0` (defaults file and DTO, `@IsInt() @Min(0)`).
- Hand-written SQL appended to the migration: `CHECK (amount_xof > 0)` on `payouts`; `CREATE UNIQUE INDEX one_open_payout ON billing.payouts (account_type, account_owner_id) WHERE status IN ('DRAFT','APPROVED')`.

- [ ] **Step 1:** Edit the schema; `pnpm prisma format && pnpm prisma validate`. Expected: valid.
- [ ] **Step 2:** `pnpm prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script > prisma/migrations/<ts>_payouts/migration.sql`, append the SQL above. `ReferralReward` has no rows in any environment: add `type` and `source_id` as `NOT NULL` directly.
- [ ] **Step 3:** `pnpm prisma migrate deploy` (dev), same with `DATABASE_URL=postgresql://moncompagnon:moncompagnon@localhost:5443/moncompagnon_test`, then `pnpm prisma generate && pnpm typecheck`. Expected: no error.
- [ ] **Step 4:** Add to `test/settings.e2e-spec.ts`: defaults `payoutMinXof` 0 and `rewardAutoApproveMaxXof` 0 are returned and can be changed. Run it. Expected: PASS.
- [ ] **Step 5:** Commit `feat: payout and reward-source schema`.

### Task 2: A finished visit is owed to the companion

**Files:** Modify `src/modules/visits/missions.repository.ts` (`complete`); test `test/visits-complete.e2e-spec.ts`.

**Interfaces:**
- Consumes: `LedgerService.postIn`, `LedgerService.balance` (lot 1d-1; `MissionsRepository` already receives `LedgerService`).
- Produces: inside `complete`'s transaction, posting `VISIT_EARNED` (reference = visit id): `PLATFORM_REVENUE` −fee, `COMPANION_PAYABLE(companionId)` +fee, with fee = `companionFeeXof` of the visit's subscription plan read in the same transaction; fee 0 → no posting.

- [ ] **Step 1: Test** — after `POST /visits/:id/complete` on a Standard visit: `ledger.balance({ type: 'COMPANION_PAYABLE', ownerId: companion.companionId })` is `2500`; completing again → 409 and the balance is still `2500`; an `EXTRA` visit completed also adds `2500`.
- [ ] **Step 2:** Run `pnpm test:e2e test/visits-complete.e2e-spec.ts`. Expected: FAIL (balance 0).
- [ ] **Step 3:** Implement. **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit `feat: a finished visit is owed to the companion`.

### Task 3: Payouts

**Files:** Create `src/modules/payouts/{payouts.module,payouts.controller,payouts.service,payouts.repository}.ts`, `dto/{sent,failed,payout-account,payouts-query}.dto.ts`; modify `src/app.module.ts`, `src/modules/jobs/{jobs.module,jobs.service}.ts`, `src/modules/ledger/ledger.repository.ts` + `ledger.service.ts`; tests `test/payouts.e2e-spec.ts`.

**Interfaces:**
- Consumes: `LedgerService`, `SMS_SENDER` (exported by `AuthModule`), `FieldCipher`, `AuditService`, `SettingsService`, `CLOCK`.
- Produces:
  - `LedgerService.positiveBalances(type: 'COMPANION_PAYABLE' | 'AFFILIATE_PAYABLE'): Promise<{ ownerId: string; balanceXof: number }[]>` (accounts with balance > 0) and `LedgerService.entriesSince(ref: AccountRef, since: Date | null): Promise<{ kind: string; referenceId: string | null; amountXof: number; at: Date }[]>`.
  - `PayoutsService.generate(): Promise<number>` — for each positive debt ≥ `payoutMinXof` whose payee has a number: under `pg_advisory_xact_lock(hashtext('payout:' || accountOwnerId))`, create a `DRAFT` or update the existing `DRAFT` (amount = balance, number and operator re-copied); never touches an `APPROVED` one. Returns how many drafts exist after the run. Number source: companion → `CompanionProfile.momoNumberEnc/momoOperator`; affiliate → `PayoutAccount`.
  - `PayoutsService.onDrafted(listener: (payout: Payout, tx) => Promise<void>)` and `onSent(listener: (payout: Payout, tx) => Promise<void>)` — hooks used by Task 5.
  - Routes (`FINANCE`): `GET /admin/payouts?status=` → `[{ id, status, amountXof, payee: { firstName, lastName, role }, momoNumber (decrypted), momoOperator, operatorRef, failureNote, createdAt, approvedAt, sentAt, lines: [{ kind, amountXof, at }] }]`; `GET /admin/payouts/missing-numbers` → `[{ firstName, lastName, role, balanceXof }]`; `POST /admin/payouts/generate` → `{ drafts }`; `POST /admin/payouts/:id/approve`; `POST /admin/payouts/:id/sent { operatorRef (1–100 chars) }`; `POST /admin/payouts/:id/failed { note (1–300) }`.
  - `sent`: one transaction, row lock on the payout; `APPROVED` only (else 409 `Payout is not approved`); debt balance < amount → 409 `Debt lower than the payout`; posting `PAYOUT` (debt −amount, `PSP_CLEARING` +amount); unique violation on `operatorRef` → 409 `Operator reference already used`; then SMS (Global Constraints text) and audit after commit.
  - `GET /companions/me/earnings` (role `COMPANION`) → `{ owedXof, pending: [{ kind, amountXof, at }], payouts: [{ id, status, amountXof, operatorRef, sentAt, createdAt }] }` (`pending` = entries since the last `SENT` payout).
  - `GET /payout-account` → `{ momoNumber, momoOperator } | null`; `PUT /payout-account { momoNumber (Bénin phone, normalised like sign-up), momoOperator ('MTN' | 'MOOV' | 'CELTIIS') }` — role `AFFILIATE` only.
  - `JobsService`: queue `payouts-weekly`, cron `0 5 * * 1`, worker calls `PayoutsService.generate()`.

- [ ] **Step 1: Tests** (`test/payouts.e2e-spec.ts`; debts created by completing visits as in Task 2, companion number set with `prisma.companionProfile.update` and `FieldCipher`):
  - generate with a 5 000 debt → one `DRAFT` of 5 000 with the companion's number; a second visit then generate again → still one draft, now 7 500;
  - **`Promise.all([generate(), generate()])`** → one draft;
  - approve, a new visit, generate → the approved one is still 7 500 and no second open payout exists;
  - `sent` with `MTN-123` → 200, debt balance 2 500, SMS text exact, audit `payout.sent`; **`sent` again → 409**, balance unchanged; next generate → new draft of 2 500;
  - **a second payout sent with `MTN-123` → 409 `Operator reference already used`**, its status still `APPROVED`;
  - `failed` → status `FAILED`, debt unchanged, next generate creates a draft again;
  - **companion without number → no draft, listed in `missing-numbers`; number changed after approval → the approved payout still shows the old number**;
  - `payoutMinXof` 10 000 → no draft for 5 000;
  - `OPS` admin → 403 on every route; `sent` on a `DRAFT` → 409;
  - companion `GET /companions/me/earnings` → `owedXof` 5 000, two `VISIT_EARNED` lines; after sent → payout listed with its reference;
  - affiliate `PUT /payout-account` then `GET` → same number; a family account → 403.
- [ ] **Step 2:** Run. Expected: FAIL (routes 404). **Step 3:** Implement. **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat: weekly payouts validated and traced by finance`.

### Task 4: Referral qualification, referrer rewards, commissions

**Files:** Create `src/modules/referrals/{rewards.service,rewards.repository}.ts`; modify `src/modules/referrals/referrals.module.ts`, `src/modules/jobs/{jobs.module,jobs.service}.ts`; tests `test/referral-rewards.e2e-spec.ts`.

**Interfaces:**
- Consumes: `AuditService`, `CLOCK`, `beninMonthStart` (move `src/modules/billing/benin-time.ts` to `src/core/common/benin-time.ts` and update its imports).
- Produces:
  - `RewardsService.tick(now: Date): Promise<void>` — replayable; runs `qualify(now)`, `commissions(now)`, then `release(now)` (Task 5; a no-op here).
  - `qualify`: for each `PENDING` referral with a `programId`, in one transaction under `pg_advisory_xact_lock(hashtext('referral:' || id))`: rule not met → nothing; same circle → `REJECTED`, `rejectReason` `Same circle`; cap reached → `REJECTED`, `Monthly cap reached`; else `QUALIFIED`, `qualifiedAt = now`, and — unless the program has `commissionPercent`, the referral has no `referrerId`, or `referrerRewardXof` is 0 — one reward `{ type: REFERRER, sourceId: referral.id, beneficiaryId: referrerId, kind: CREDIT for FAMILY/SENIOR referrers else CASH, amountXof: referrerRewardXof, status: HELD, availableAt: now + holdDays }`.
  - `commissions`: for each `QUALIFIED` or `REWARDED` referral whose program has `commissionPercent` and a `referrerId`: for each `PAID` cycle of the referred's circle among its first `commissionMonths` cycles (by `createdAt`), create `{ type: COMMISSION, sourceId: cycle.id, kind: CASH, amountXof: floor(amountDueXof × percent / 100), status: HELD, availableAt: cycle.settledAt + holdDays }`; duplicates are skipped by the unique key (`createMany … skipDuplicates`); amount 0 → skipped.
  - `JobsService`: queue `rewards-tick`, cron `*/15 * * * *`, worker calls `RewardsService.tick(new Date())`.

- [ ] **Step 1: Tests** (programs created through `/admin/referral-programs`, referred accounts through `register` with a code, paid cycle through the pot + fake provider, visit completed by a verified companion):
  - family→family program, 2 000, hold 14: before any payment → tick leaves `PENDING`; after a paid cycle only → still `PENDING`; after a `DONE` visit → `QUALIFIED` and one `HELD` `CREDIT` reward of 2 000 available in 14 days, audit `referral.qualified`;
  - **`Promise.all([tick(now), tick(now)])` then a third tick → one reward**;
  - referrer added to the referred's circle before qualification → `REJECTED` `Same circle`, no reward;
  - cap 1: two referred families qualify in the same month → the second is `REJECTED` `Monthly cap reached`;
  - companion→companion program with `qualifyCount` 2: one `DONE` visit → `PENDING`; two → `QUALIFIED`, `CASH` reward;
  - affiliate program 10 % for 2 months: first paid cycle of 22 000 → one `COMMISSION` of 2 200; **tick again → still one**; second cycle → a second; third cycle → none;
  - referral without program → never changes.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat: referrals qualify and earn held rewards`.

### Task 5: Releasing rewards — approval, ledger, welcome discount

**Files:** Modify `src/modules/referrals/{rewards.service,rewards.repository,referrals.controller,referrals.service,referrals.module}.ts`, `src/modules/plans/{subscriptions.service,plans.module}.ts`, `src/modules/payouts/payouts.module.ts` (wiring only); dto `cancel-reward.dto.ts`, `rewards-query.dto.ts`; tests in `test/referral-rewards.e2e-spec.ts`.

**Interfaces:**
- Consumes: `LedgerService.postIn`, `SettingsService.get('rewardAutoApproveMaxXof')`, `PayoutsService.onDrafted` / `onSent` (Task 3).
- Produces:
  - `RewardsService.release(now)`: each `HELD` reward with `availableAt ≤ now` and (`amountXof ≤ rewardAutoApproveMaxXof` or `approvedBy` set), in one transaction under the reward's row lock: resolve the destination — `CREDIT` → pot of the circle the beneficiary holds, else their first circle; `CASH` → `COMPANION_PAYABLE(profile id)` for a companion with a profile, `AFFILIATE_PAYABLE(user id)` for an affiliate; no destination → leave `HELD`. Post `REFERRAL_REWARD` (reference = reward id): destination +amount, `MARKETING_EXPENSE` −amount; set `ledgerTransactionId`; `CREDIT` → `PAID`, `CASH` → `AVAILABLE`; the referral becomes `REWARDED`.
  - Payout hooks: on a draft created or recalculated, `AVAILABLE` `CASH` rewards of the payee with no `payoutId` (or the same draft) get `payoutId`; on sent, rewards with that `payoutId` become `PAID`.
  - `RewardsService.grantWelcome(userId: string, circleId: string): Promise<void>` — the user's referral has a program with `referredDiscountXof > 0` and no `WELCOME` reward: create `{ type: WELCOME, sourceId: referral.id, beneficiaryId: userId, kind: CREDIT, status: PAID }` and post `REFERRAL_REWARD` into the circle's pot, in one transaction. Called by `SubscriptionsService.choose` **before** `openFirstCycle`, only when the senior had no subscription.
  - Routes (`MARKETING`): `GET /admin/referral-rewards?status=` → `[{ id, type, kind, amountXof, status, availableAt, approved: boolean, beneficiary: { firstName, lastName, role }, referred: { firstName, lastName }, program: { code } }]`; `POST /admin/referral-rewards/:id/approve` (`HELD` only, sets `approvedBy`, audit `reward.approved`); `POST /admin/referral-rewards/:id/cancel { reason (1–300) }` (`HELD` only → `CANCELLED`, audit `reward.cancelled`; other statuses → 409 `Reward can no longer be cancelled`).
  - `GET /referrals/me`: each referral gains `reward: { status, amountXof } | null` (the `REFERRER` reward), and the body gains `commissions: { heldXof, availableXof, paidXof }`.

- [ ] **Step 1: Tests:**
  - threshold 0: a `HELD` reward past its date → tick leaves it `HELD`, pot unchanged; **approved but 1 day before `availableAt` → still `HELD`**; approved and date passed → `PAID`, referrer's pot +2 000, `MARKETING_EXPENSE` −2 000, referral `REWARDED`; tick again → pot still +2 000;
  - threshold 5 000: a 2 000 reward past its date is released without approval;
  - companion bonus: released → `AVAILABLE`, `COMPANION_PAYABLE` +amount; payout generated → reward has the `payoutId`; payout sent → `PAID`;
  - affiliate commission released → `AFFILIATE_PAYABLE(user id)` +2 200 and `GET /referrals/me` shows `commissions.availableXof` 2 200;
  - family referrer with no circle → stays `HELD`; after they create a senior → released;
  - cancel a `HELD` reward → `CANCELLED`, never released; cancel a `PAID` one → 409; `OPS` → 403;
  - welcome discount 3 000: referred holder chooses Standard → pot 3 000, `cycle.missingXof` 19 000; choosing another pending plan → still 3 000; a family without referral → pot 0.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat: rewards are approved, released into the ledger and paid`.

### Task 6: Finance figures, seed, README, full suite

**Files:** Create `src/modules/payments/admin-payments.controller.ts` (+ repository methods); modify `src/modules/payouts/payouts.controller.ts`, `src/cli/seed.ts`, `README.md`; tests `test/finance-admin.e2e-spec.ts`.

**Interfaces — produces (`FINANCE`):**
- `GET /admin/payments` → last 50 succeeded payments `[{ id, amountXof, provider, confirmedAt, payer: { firstName, lastName }, senior: { firstName, lastName } }]`.
- `GET /admin/finance/summary` → `{ revenueMonthXof, companionDebtXof, affiliateDebtXof, potsXof, payoutsToSend }` — revenue = sum of `PLATFORM_REVENUE` entries since the start of the Bénin month; debts and pots = sums of the account type; `payoutsToSend` = count of `APPROVED`.

- [ ] **Step 1: Test** — a 22 000 cycle paid and one visit done: `revenueMonthXof` 19 500, `companionDebtXof` 2 500, `potsXof` 0; the payment is listed with the payer's first name; `OPS` → 403.
- [ ] **Step 2:** FAIL, implement, PASS.
- [ ] **Step 3:** Seed (idempotent): the demo finished visit gets its `VISIT_EARNED` posting; Julienne's companion profile gets a demo Mobile Money number. README: section « Versements et récompenses » (weekly flow, manual transfer, operator reference, reward hold and approval).
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e`. Expected: all green.
- [ ] **Step 5:** Commit `feat: real finance figures; seed and docs for payouts`.

### Task 7: Front

**Repo:** `Mon Companon Web`, branch `feature/payouts`.

**Files:** `lib/api/contract.ts` (`ApiEarnings`, `ApiAdminPayout`, `ApiMissingNumber`, `ApiAdminReward`, `ApiFinanceSummary`, `ApiAdminPayment`, `ApiPayoutAccount`; `ApiReferrals` gains `reward` per referral and `commissions`), `lib/api/payouts.ts`, `lib/api/admin.ts`, `lib/api/errors.ts` (French for the new 409 messages); pages `accompagnant/gains`, `admin/paiements`, `admin` (overview revenue), `admin/layout.tsx`, new `admin/versements`, `admin/parrainage`, `partenaire`; components `components/dashboards/admin/{PayoutsPanel,RewardsPanel}.tsx`, `components/dashboards/partenaire/PayoutAccountForm.tsx`; `components/dashboards/common/ReferralCard.tsx`; nav entry « Versements » in `lib/dashboards/admin.ts`.

- `PayoutsPanel`: four lists — to approve (`DRAFT`, button « Valider »), to send (`APPROVED`: number, operator, amount, field « Référence de l'opérateur » + « Marquer envoyé », and « Échec » with a note), sent, failed; a « Numéro manquant » list; a « Générer les versements » button.
- `RewardsPanel` on `admin/parrainage`: `HELD` rewards with « Valider » and « Annuler » (reason).
- Companion « Gains »: owed amount, pending lines, payouts with status and reference.
- Partner page: commissions (held, available, paid) and `PayoutAccountForm`.
- `ReferralCard`: reward status and amount per referral when present.
- Remove the mocks no longer used (`getCompanionPayouts`, `getFamilyPayments`, `getPayoutOrders`, `getMonthlyRevenue`, `getCommissionRate` and their mock data and types).

- [ ] **Step 1:** Implement; `pnpm lint`, `pnpm tsc --noEmit`, `pnpm build` clean (no new warning).
- [ ] **Step 2:** Browser run on the dev database (API + `pnpm dev -p 3100`): companion completes a visit → « Gains » shows 2 500 owed; admin with `FINANCE` generates, approves, marks sent with a reference → companion sees the payout and its reference; partner saves a payout number. Admin sign-in needs TOTP: enable it for the seed super admin, then **reset it** afterwards (`UPDATE identity.users SET totp_secret_enc=NULL, totp_enabled_at=NULL, totp_last_step=NULL, totp_failed_count=0 WHERE email='superadmin@moncompagnon.bj'`).
- [ ] **Step 3:** Commit `feat: payouts, earnings and referral rewards screens`.

### Task 8: Merge

- [ ] **Step 1:** Final whole-branch review (both repos), fix pass, full suite green.
- [ ] **Step 2:** Merge `feature/payouts` into `main` with `--no-ff` in both repos and push.
