# Lot 1d-1 — Encaisser : cagnotte, paiements, journal, renouvellement — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Families (and the senior, within a cap) put money in the circle's
pot through KkiaPay Mobile Money; the pot pays the plan each month, extra
visits and late-cancel fees; a missing amount calls the holder, then
suspends. Every franc goes through a double-entry ledger. No money goes out
yet (payouts and referral rewards: 1d-2).

**Architecture:** New Postgres schema `billing`. Modules: `ledger`
(accounts, transactions, balances — no dependency, used by `visits` and
`billing`), `payments` (Payment, provider interface, KkiaPay + fake,
confirm, webhook), `billing` (pot view, contributions, billing cycles,
settlement, reminders, holder call, suspension, scheduler), `jobs`
(`pg-boss`, one scheduled tick). A money effect is written **in the same
database transaction** as the business event that causes it (booking an
extra visit, late cancel, settlement), through
`LedgerRepository.postIn(tx, …)`.

**Tech Stack:** NestJS 12, Prisma 7, PostgreSQL 17, `pg-boss` (new
dependency, approved 2026-12-05), Vitest + supertest; KkiaPay widget
`https://cdn.kkiapay.me/k.js` on the front (repo `Mon Companon Web`).

**Spec:** `docs/specs/2026-12-04-domain-model-design.md` — sections 3
(cercle et cagnotte), 5 (argent), 5 bis (only `Referral.programId`), 7, and
the `billing` part of section 8. Builds on 1c (`main`).

## Global Constraints

- Every earlier constraint still applies: controller/service/repository/
  module/dto per domain, only repositories touch Prisma, `.js` imports, one
  commit per task, **no Claude attribution in commits**, amounts are integer
  XOF, outsiders of a circle get 404 `Senior not found`.
- Decisions of 2026-12-05 (Eldo): provider **KkiaPay** behind an interface,
  a **fake** provider for dev/tests (refused in production, like the SMS
  console); **`pg-boss`** for scheduled work; **`Referral.programId`**;
  lot split 1d-1 (money in) / 1d-2 (money out).
- Ledger: every `LedgerTransaction` has ≥ 2 entries, no zero entry, entries
  sum to **0**; a balance is the sum of the account's entries, never a stored
  column. Sign convention: the pot, payables and revenue **grow with
  positive entries**; `PSP_CLEARING` and `PSP_FEES` take the counterparts.
  `(kind, referenceId)` is unique: the same event can never be posted twice.
- A payment is `SUCCEEDED` only after a **server-side verification** with
  the provider (`POST {base}/api/v1/transactions/status`, headers
  `x-api-key`, `x-private-key`, `x-secret-key`, body `{ transactionId }`;
  base `https://api-sandbox.kkiapay.me` or `https://api.kkiapay.me`) that
  returns `status: "SUCCESS"` and `amount` equal to the payment's
  `amountXof`. A `transactionId` is used by one payment only
  (`providerRef @unique`). The webhook is only a trigger to run the same
  verification: its body is never trusted.
- Settings added (defaults, editable by `SUPER_ADMIN`): `billingLeadDays`
  10, `holderGraceDays` 5, `extraVisitPlatformFeeXof` **2 500** (to confirm
  by Eldo). Reminder days are fixed in code: **J-7, J-3, J-1**.
- Extra visit price = `plan.companionFeeXof + extraVisitPlatformFeeXof`
  (5 000 FCFA with the pilot plans), **paid from the pot only**.
- Shares: `EQUAL` = ⌈amountDue ÷ active HOLDER+MEMBER count⌉; `FIXED` =
  `fixedShareXof` (0 when unset); `FREE` = no share, the cycle's missing
  amount is shown to everyone. The senior account never has a share.
- Senior payments: allowed only when `SeniorProfile.monthlySpendCapXof` > 0,
  total of the senior's succeeded contributions in the current Bénin
  calendar month + new amount ≤ cap; each succeeded senior payment sends an
  SMS to every active HOLDER/MEMBER.
- SMS texts (French, exact):
  - reminder: `Mon Compagnon : il manque {missing} FCFA dans la cagnotte de {seniorFirstName} pour le {dueDate}. Votre part : {share} FCFA.` (FREE: without the last sentence)
  - holder call: `Mon Compagnon : la cagnotte de {seniorFirstName} n'a pas suffi. Il reste {missing} FCFA à payer avant le {deadline}, sinon les visites seront suspendues.`
  - suspension: `Mon Compagnon : la formule de {seniorFirstName} est suspendue faute de paiement. L'argent versé reste dans la cagnotte.`
  - senior payment: `Mon Compagnon : {seniorFirstName} a versé {amount} FCFA dans sa cagnotte.`
- Env: `PAYMENT_PROVIDER` (`fake` | `kkiapay`; `fake` refused when
  `NODE_ENV=production`), `KKIAPAY_PUBLIC_KEY`, `KKIAPAY_PRIVATE_KEY`,
  `KKIAPAY_SECRET_KEY`, `KKIAPAY_SANDBOX` (default `true`),
  `KKIAPAY_WEBHOOK_SECRET`, `JOBS_ENABLED` (default `true`, `false` in tests).
- Audit: `payment.succeeded`, `payment.manual`, `billing.settled`,
  `billing.holder_called`, `billing.suspended`.
- Branches `feature/billing` (API) and `feature/billing` (web) from `main`,
  merge `--no-ff`.

## Out of this lot

Payouts to companions and the `VISIT_EARNED` posting, referral
qualification, rewards and affiliate commissions, refunds through KkiaPay
(1d-2); notifications other than SMS, invoices as PDF, disputes (1e).
FedaPay, cards saved on file, withdrawals from the pot (never: BCEAO).

## Review Focus

1. **The same money counted twice** — the browser confirm and the webhook
   arrive together for one payment, or one `transactionId` is sent for two
   payments: one ledger posting, one `SUCCEEDED` payment, the second gets
   409 (Task 4).
2. **A forged or wrong payment** — a `transactionId` that the provider says
   failed, that is for a smaller amount, or a webhook with a bad secret: no
   money in the pot (Task 4).
3. **Spending money the pot doesn't have** — two extra visits booked at the
   same time with a balance for one: one 201, one 409 (Task 6).
4. **The scheduler running twice** — two ticks at the same time (two pods)
   or a tick re-run after a crash: one settlement, one reminder per member
   and per day (Task 7).
5. **A senior spending without limit** — cap 0, or a payment that would
   pass the monthly cap: refused before any provider call (Task 5).

---

### Task 1: Schema `billing` and `Referral.programId`

**Files:** Modify `prisma/schema.prisma`; create migration `<ts>_billing`.

**Interfaces — produces (Prisma, schema `billing`, `@@map` snake_case):**
- `enum PaymentProvider { KKIAPAY MANUAL FAKE }`,
  `enum PaymentPurpose { POT_CONTRIBUTION }`,
  `enum PaymentStatus { PENDING SUCCEEDED FAILED }`,
  `enum CycleStatus { OPEN HOLDER_CALLED PAID DEFAULTED }`,
  `enum LedgerAccountType { PSP_CLEARING PSP_FEES CIRCLE_POT COMPANION_PAYABLE PLATFORM_REVENUE }`
- `Payment { id, payerId, circleId, purpose, amountXof, provider, providerRef String? @unique, idempotencyKey String @unique, status @default(PENDING), feesXof Int?, failureReason String?, note String?, confirmedAt DateTime?, createdAt, updatedAt }`, index `[circleId, createdAt]`, `[payerId, createdAt]`
- `BillingCycle { id, subscriptionId, amountDueXof, dueAt, holderDeadlineAt?, status @default(OPEN), lastReminderDays Int?, settledAt?, createdAt }`, index `[status, dueAt]`
- `LedgerAccount { id, type, ownerId String? @db.Uuid }` `@@unique([type, ownerId])`
- `LedgerTransaction { id, kind String, referenceId String? @db.Uuid, createdBy String? @db.Uuid, createdAt }` `@@unique([kind, referenceId])`
- `LedgerEntry { id, transactionId, accountId, amountXof Int }` index `[accountId]`
- `growth.Referral` gains `programId String? @db.Uuid` (relation to `ReferralProgram`, `onDelete: Restrict`).

**Hand-written SQL appended to the migration:**
- CHECKs: `payments.amount_xof > 0`; `billing_cycles.amount_due_xof > 0`;
  `ledger_entries.amount_xof <> 0`.
- `CREATE UNIQUE INDEX one_open_cycle ON billing.billing_cycles (subscription_id) WHERE status IN ('OPEN','HOLDER_CALLED');`
- `LedgerAccount` with a NULL owner (platform accounts): `CREATE UNIQUE INDEX one_platform_account ON billing.ledger_accounts (type) WHERE owner_id IS NULL;`

- [ ] **Step 1:** Write the models, `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` against the dev DB, append the SQL.
- [ ] **Step 2:** `migrate deploy` on test and dev DBs, `pnpm prisma generate && pnpm typecheck`. Expected: applies, clean.
- [ ] **Step 3:** Commit `feat: billing schema and referral program on each referral`.

### Task 2: Ledger

**Files:** `src/modules/ledger/{ledger.module,ledger.service,ledger.repository}.ts`; tests `src/modules/ledger/ledger.service.spec.ts`, `test/ledger.e2e-spec.ts`.

**Interfaces — produces:**
- `type AccountRef = { type: LedgerAccountType; ownerId?: string }`
- `type Posting = { kind: string; referenceId?: string; createdBy?: string; entries: { account: AccountRef; amountXof: number }[] }`
- `assertBalanced(p: Posting): void` (pure: ≥ 2 entries, integers, no zero, sum 0; else throws `Error('Unbalanced posting')`).
- `LedgerRepository.postIn(tx: Prisma.TransactionClient, p: Posting): Promise<string>` — asserts, upserts accounts, creates transaction + entries; a duplicate `(kind, referenceId)` throws `ConflictException('Already posted')`.
- `LedgerService.post(p)`, `LedgerService.balance(ref: AccountRef): Promise<number>`, `potBalance(circleId)`.
- Kinds used in this lot: `CONTRIBUTION`, `RENEWAL`, `EXTRA_VISIT`, `EXTRA_VISIT_REFUND`, `LATE_CANCEL_FEE`.

- [ ] **Step 1: Tests** — unit: `assertBalanced` refuses one entry, a zero entry, `{+100, -99}`, a decimal. e2e (service on the test DB): post `CONTRIBUTION` pot(c1) +5 000 / clearing −5 000 → `potBalance(c1)` 5 000; same `(kind, referenceId)` again → `Already posted` and balance still 5 000; two circles do not mix.
- [ ] **Step 2–4:** FAIL, implement, PASS. Commit `feat: double-entry ledger`.

### Task 3: Payment providers

**Files:** `src/modules/payments/providers/{payment.provider,kkiapay.provider,fake.provider}.ts`, env in `src/core/config/env.ts`; tests `src/modules/payments/providers/*.spec.ts`.

**Interfaces — produces:**
- `PAYMENT_PROVIDER` token; `interface PaymentProviderClient { name: 'KKIAPAY' | 'FAKE'; verify(transactionId: string): Promise<{ status: 'SUCCESS' | 'FAILED' | 'UNKNOWN'; amountXof: number; feesXof: number; feePaidBy: 'customer' | 'merchant' }>; checkout(): { provider: 'KKIAPAY' | 'FAKE'; publicKey?: string; sandbox?: boolean } }`
- `KkiapayProvider.verify`: `fetch` POST (no SDK) as in Global Constraints; maps `status` `SUCCESS` → SUCCESS, any other documented failure (`FAILED`, `INSUFFICIENT_FUND`, `TRANSACTION_NOT_FOUND`, …) → FAILED, network error or 5xx → UNKNOWN (payment stays PENDING); `feeSupportedBy` → `feePaidBy`.
- `FakeProvider.verify('fake-SUCCESS-5000')` → `{ SUCCESS, 5000, 0, customer }`; `'fake-FAILED-…'` → FAILED; anything else → FAILED.
- Env validation: `PAYMENT_PROVIDER` `fake` | `kkiapay`, `fake` refused in production (same validator style as `SMS_PROVIDER`); `kkiapay` requires the three keys and `KKIAPAY_WEBHOOK_SECRET`.

- [ ] **Step 1: Tests** — unit with a stubbed `fetch`: sends the three headers and `{ transactionId }` to the sandbox URL when `KKIAPAY_SANDBOX=true`; `SUCCESS` maps, `INSUFFICIENT_FUND` → FAILED, `fetch` rejection → UNKNOWN. Fake provider cases above. Env: `NODE_ENV=production` + `fake` → invalid.
- [ ] **Step 2–4:** FAIL, implement, PASS. Commit `feat: KkiaPay and fake payment providers`.

### Task 4: Payments — create, confirm, webhook

**Files:** `src/modules/payments/{payments.module,payments.controller,payments.service,payments.repository}.ts`, dtos; test `test/payments.e2e-spec.ts`.

**Interfaces:**
- Consumes: Task 2 `postIn`, Task 3 provider.
- Produces:
  - `PaymentsService.open(input: { payerId; circleId; amountXof; idempotencyKey; provider?: 'MANUAL' }): Promise<Payment>` — same `idempotencyKey` returns the existing payment (any other field different → 409 `Idempotency key reused`).
  - `PaymentsService.onSucceeded(listener: (p: Payment, tx) => Promise<void>)` — registration used by `billing` to settle in the same transaction.
  - `POST /payments/:id/confirm { transactionId }` (the payer only, else 404 `Payment not found`) → payment.
  - `POST /payments/kkiapay/webhook` (public, header `x-kkiapay-secret` compared in constant time with `KKIAPAY_WEBHOOK_SECRET`, else 401): finds the payment by `partnerId` (= payment id), runs the same confirmation; always 200 for an unknown payment (logged).
  - `PaymentsService.recordManual(circleId, amountXof, note, adminId)` → a `MANUAL` payment already `SUCCEEDED` (no provider call), audit `payment.manual`.

**Confirmation algorithm (one DB transaction):** `SELECT … FOR UPDATE` the payment; already `SUCCEEDED` with the same `transactionId` → return it (idempotent); other final state → 409 `Payment already closed`; call `verify` **before** opening the transaction; `UNKNOWN` → 202 and stays `PENDING`; `FAILED` or amount ≠ `amountXof` → `FAILED` with reason; `SUCCESS` → set `providerRef` (unique violation → 409 `Transaction already used`), `SUCCEEDED`, `feesXof`, `confirmedAt`, post `CONTRIBUTION` (pot +amount; clearing −(amount − fees) and `PSP_FEES` −fees when the merchant pays the fee, else clearing −amount), run listeners, audit `payment.succeeded`.

- [ ] **Step 1: Tests** (fake provider) — confirm `fake-SUCCESS-5000` on a 5 000 payment → SUCCEEDED, pot 5 000; same call twice → one posting; **confirm and webhook in `Promise.all`** → pot 5 000; `fake-SUCCESS-1000` on 5 000 → FAILED, pot 0; the same `transactionId` on a second payment → 409 `Transaction already used`; webhook with a bad secret → 401; another user confirming → 404; same `idempotencyKey` twice → same payment id.
- [ ] **Step 2–4:** FAIL, implement, PASS. Commit `feat: payments verified with the provider before they count`.

### Task 5: The pot — view and contributions

**Files:** `src/modules/billing/{billing.module,pot.controller,pot.service,billing.repository,shares.ts}.ts`, dtos; tests `src/modules/billing/shares.spec.ts`, `test/pot.e2e-spec.ts`. Export `SMS_SENDER` from `AuthModule`.

**Interfaces:**
- Consumes: `CircleAccess.require`, `LedgerService.potBalance`, `PaymentsService.open`, `SubscriptionsService`.
- Produces:
  - `shares(mode: ShareMode, amountDueXof: number, members: { userId; role; fixedShareXof: number | null }[]): Map<userId, number>` (pure, rules in Global Constraints).
  - `GET /seniors/:id/pot` (any active member, senior account included) → `{ balanceXof, cycle: { id, amountDueXof, dueAt, status, holderDeadlineAt, missingXof } | null, shares: [{ userId, firstName, shareXof, paidXof }], payments: [{ firstName, amountXof, provider, at }] (last 20 succeeded) }`; `paidXof` = the member's succeeded contributions since the cycle's `createdAt`.
  - `POST /seniors/:id/pot/contributions { amountXof (≥ 100), idempotencyKey (uuid) }` → `{ paymentId, amountXof, checkout }` (HOLDER, MEMBER; SENIOR under the cap rule, else 403 `Senior purchases disabled` / 409 `Monthly cap reached`).
  - `POST /admin/seniors/:id/pot/manual { amountXof, note }` (`FINANCE`) — cash received by the team.
  - Senior payment succeeded → SMS to every active HOLDER/MEMBER (listener of Task 4).

- [ ] **Step 1: Tests** — unit `shares`: EQUAL 22 000 for 3 → 7 334 each; FIXED with one null → 0 for that member; FREE → empty; SENIOR role never in the map. e2e: holder contributes 5 000 (confirm with fake) → pot shows 5 000, payment listed with first name; outsider → 404; senior with cap 0 → 403; cap 10 000, already 8 000 this month, new 3 000 → 409 **before any payment row exists**; senior payment succeeds → each family member got the SMS; FINANCE manual 22 000 → pot +22 000; OPS → 403.
- [ ] **Step 2–4:** FAIL, implement, PASS. Commit `feat: family pot, contributions and cash recorded by finance`.

### Task 6: Billing cycles, settlement, extra visits, late fees

**Files:** `src/modules/billing/{billing.service,cycles.repository}.ts`; modify `src/modules/plans/*` (activation), `src/modules/visits/visits.repository.ts` (`book`, `cancelLate`, cancellation of an extra visit), `src/modules/settings/settings.defaults.ts`; tests `test/billing-cycles.e2e-spec.ts`, `test/visits-extra.e2e-spec.ts`; update `test/plans.e2e-spec.ts`, `test/visits-booking.e2e-spec.ts`.

**Interfaces:**
- Produces:
  - `BillingService.settle(cycleId: string, now: Date): Promise<'PAID' | 'SHORT'>` — one transaction, `pg_advisory_xact_lock` on the circle; pot ≥ due → post `RENEWAL` (pot −due, revenue +due, `referenceId` = cycle id), cycle `PAID`, subscription `ACTIVE`; period: first cycle → `[now, +1 month]`, later cycles → keep the period already opened at the holder call or `[previous end, +1 month]`.
  - Choosing a plan (`PUT /seniors/:id/subscription`) opens the **first cycle** due now for the plan price (changing a pending plan updates its amount); a succeeded contribution or manual payment settles an open cycle that is due. **`POST /admin/subscriptions/:id/activate` is removed**: activation comes from the money.
  - Booking: subscription `ACTIVE` **or `HOLDER_CALLED`**; no included visit nor credit left → `EXTRA` priced as in Global Constraints, posted `EXTRA_VISIT` (pot −price, revenue +price) in the booking transaction, pot balance < price → 409 `Pot balance too low`.
  - Extra visit cancelled early or declined by the companion → `EXTRA_VISIT_REFUND` (reverse). Late cancel of any visit → `LATE_CANCEL_FEE` in the same transaction: pot −fee, `COMPANION_PAYABLE(companion)` +share, revenue +(fee − share) (the balance may go below 0: the next cycle needs more).
  - `GET /seniors/:id/subscription` adds `extraVisitPriceXof`.
  - Settings: `billingLeadDays`, `holderGraceDays`, `extraVisitPlatformFeeXof`.

- [ ] **Step 1: Tests** — holder chooses Standard → cycle 22 000 OPEN, subscription PENDING; contribution 22 000 → PAID, ACTIVE, period one month; contribution 10 000 → still PENDING; Standard with 4 visits used and 0 credit: pot 5 000 → extra visit 201 kind EXTRA, pot 0; **two extra bookings in `Promise.all` with 5 000 in the pot** → one 201, one 409; extra cancelled early → pot back to 5 000; late cancel → pot −2 500 and companion payable 1 500; `/admin/subscriptions/:id/activate` → 404.
- [ ] **Step 2–4:** FAIL, implement, PASS. Commit `feat: the pot pays the plan, extra visits and late fees`.

### Task 7: Scheduler — cycles, reminders, holder call, suspension

**Files:** `src/modules/billing/billing.scheduler.ts`, `src/modules/jobs/{jobs.module,jobs.service}.ts`; modify `src/modules/visits/visits.service.ts` (`cancelFuture(seniorId, reason)`); add dependency `pg-boss`; tests `test/billing-scheduler.e2e-spec.ts`.

**Interfaces:**
- `BillingScheduler.tick(now: Date): Promise<void>`, idempotent, each step under the circle's advisory lock:
  1. `ACTIVE` subscription whose `currentPeriodEnd − now ≤ billingLeadDays` and no open cycle → cycle `{ amountDue: plan price, dueAt: currentPeriodEnd }`.
  2. Reminders: open cycle, pot < due, `daysLeft ∈ {7,3,1}` (ceil to the day) and `lastReminderDays` null or greater → SMS to each HOLDER/MEMBER whose `paidXof < shareXof` (FREE: all), then `lastReminderDays = d`.
  3. `OPEN` cycle with `dueAt ≤ now` → `settle`; `SHORT` → cycle and subscription `HOLDER_CALLED`, `holderDeadlineAt = dueAt + holderGraceDays`, period opened `[dueAt, +1 month]`, SMS to the holder, audit `billing.holder_called`.
  4. `HOLDER_CALLED` past the deadline → `settle`; still `SHORT` → cycle `DEFAULTED`, subscription `SUSPENDED`, `currentPeriodEnd = now`, `VisitsService.cancelFuture` (no fee, extra visits refunded), SMS to all members, audit `billing.suspended`.
- `JobsService`: when `JOBS_ENABLED`, starts `pg-boss` on `DATABASE_URL`, `schedule('billing-tick', '*/15 * * * *')`, worker calls `tick(new Date())`; stops on shutdown.
- A contribution during `HOLDER_CALLED` settles at once (listener of Task 4).

- [ ] **Step 1: Tests** (clock injected, `JOBS_ENABLED=false`) — period ending in 10 days → one cycle, a second tick → still one; J-7 with 0 in the pot → reminder to both members, same tick again → no new SMS, J-3 → new reminder; member who paid their share gets none; at J with 10 000 → HOLDER_CALLED, booking still allowed; 12 000 paid during the grace → ACTIVE; deadline passed without money → SUSPENDED, future visits CANCELLED, pot keeps 10 000; **two ticks in `Promise.all`** → one cycle, one SMS each.
- [ ] **Step 2–4:** FAIL, implement, PASS. Commit `feat: renewal, reminders, holder call and suspension`.

### Task 8: Referral program on each referral, seed, README, full suite

**Files:** `src/modules/referrals/referrals.repository.ts` (`attach`), `src/cli/seed.ts`, `README.md`, `.env.example`.

- [ ] **Step 1: Test** in `test/referrals.e2e-spec.ts`: with an active FAMILY→FAMILY program, a family signing up through a family's code gets `programId` = that program; no active program → null; switching the program later does not change it.
- [ ] **Step 2–3:** FAIL, implement (program looked up by referrer role and referred role at attach time; campaign codes: referrer role = `AFFILIATE`), PASS.
- [ ] **Step 4:** Seed: the demo pot gets one manual payment of 22 000 recorded as the demo subscription's first cycle (`PAID`), idempotent. README: section « Cagnotte et paiements » (sandbox numbers `97000000` success / `97000002` insufficient funds, fake provider in dev). `.env.example` gets the new variables with `PAYMENT_PROVIDER=fake`.
- [ ] **Step 5:** `pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e` green. Commit `feat: referral program kept from sign-up; seed and docs for billing`.

### Task 9: Front — pot, contributions, extra visits

**Repo:** `Mon Companon Web`, branch `feature/billing`.

**Files:** `lib/api/contract.ts` (`ApiPot`, `ApiCheckout`, `ApiPayment`), `lib/api/pot.ts` (`getPot(seniorId)`), `components/dashboards/common/PotCard.tsx`, `components/dashboards/common/ContributeButton.tsx`, `lib/kkiapay.ts` (loads `https://cdn.kkiapay.me/k.js` once, `pay({ amount, key, sandbox, partnerId, phone? }) → Promise<transactionId>` through `openKkiapayWidget` + `addSuccessListener` / `addFailedListener`); pages `proche/paiements`, `proche/seniors` (pot card under the plan), `senior/paiements`; `PlanVisitButton` shows « Visite supplémentaire : {price} FCFA, payée par la cagnotte » when no visit is left.

- `ContributeButton`: amount field (default: the member's missing share), creates the contribution with a fresh `crypto.randomUUID()` idempotency key, then KkiaPay widget → `POST /payments/:id/confirm`; with the `FAKE` provider a « Simuler le paiement » button confirms `fake-SUCCESS-{amount}`; 202 → « Paiement en cours de vérification ».
- Remove the mocks the pages no longer use (`InvoiceHistory`, `PaymentMethodsCard` on these pages, `getFamilyInvoices`, `getSeniorInvoices`, `getPaymentMethods`, `getSeniorSubscription` if unused elsewhere).
- Holder-call banner on the family overview when a cycle is `HOLDER_CALLED`: « Il reste {missing} FCFA à payer avant le {deadline} ».
- Admin `abonnements`: « Paiement reçu : activer » becomes « Enregistrer un paiement en espèces » (amount + note) on cycles waiting for money.

- [ ] **Step 1:** Implement; `pnpm lint`, `pnpm tsc --noEmit`, `pnpm build` clean.
- [ ] **Step 2:** Browser run with the fake provider: holder chooses a plan → pot card shows 22 000 due → contribution 22 000 simulated → plan active; extra visit booked from the pot; senior account with cap 0 cannot contribute.
- [ ] **Step 3:** Commit `feat: families fill the pot and pay through Mobile Money`.

### Task 10: KkiaPay sandbox check, merge

- [ ] **Step 1:** With Eldo's sandbox keys in `.env` (`PAYMENT_PROVIDER=kkiapay`, `KKIAPAY_SANDBOX=true`): contribution with MTN `97000000` → SUCCEEDED; `97000002` → FAILED, pot unchanged. Without keys: skipped and said so in the final message.
- [ ] **Step 2:** Merge both `feature/billing` branches `--no-ff` into `main`, push.
