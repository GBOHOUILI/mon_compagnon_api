# Promo-code referral and new price grid — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Anyone brings a family or a senior with a promo code and earns 10 % of each paid month for 3 months, the referred gets 10 % off the first month, and the demo data and public pricing page show the new grid.

**Architecture:** The reward engine of lot 1d-2 stays; this lot narrows it (no companion referrals, qualification on a paid month), adds a percentage welcome discount and a public code check, and replaces hard-coded prices on the site with the API's plans. Prices are data: only defaults and the seed change.

**Tech Stack:** NestJS 12 ESM, Prisma 7, Vitest + supertest; Next 14.

**Spec:** `docs/specs/2026-12-07-referral-pricing-design.md`.

## Global Constraints

- Project rules unchanged: controller/service/repository/module/dto per domain, only repositories touch Prisma, `.js` imports, English comments on non-obvious decisions only, integer XOF, no new dependency, no Claude attribution in commits, one commit per task, branches `feature/referral-pricing` in both repos, merge `--no-ff`.
- Only `FAMILY` and `SENIOR` accounts can be referred. A code never blocks a sign-up.
- Program for a referral: active program for the exact pair (referrer role → referred role), else the active `AFFILIATE` → referred role program. A campaign code (no owner) counts as `AFFILIATE`.
- Qualification rule `FIRST_PAYMENT`: one cycle of the referred's circle with `status = PAID` and `settledAt >= referral.createdAt`. `COMPANION_VISITS` and `FIRST_PAID_VISIT` are no longer accepted by the API (enum values stay in the database).
- Welcome discount = `referredDiscountXof + floor(plan.priceXof × referredDiscountPercent / 100)`, credited once per referral into the circle's pot at the circle's first plan choice, for the holder's referral, else the senior's.
- Grid (demo data): `ESSENTIEL_2026` Essentiel 35 000 / 4 visits; `CONFORT_2026` Confort 65 000 / 8 visits; `SERENITE_2026` Sérénité 90 000 / 12 visits; companion 4 000 per visit on all three; wellbeing history on Confort and Sérénité only.
- Setting defaults: `extraVisitPlatformFeeXof` **5000**, `payoutMinXof` **2000**. Late-cancel settings unchanged.
- Demo programs: 10 % commission, 3 months, 10 % welcome discount, `holdDays` 14, cap 0, rule `FIRST_PAYMENT`.

## Review Focus

1. **A code typed with spaces, lower case, or belonging to oneself** — trimmed and upper-cased; one's own code is refused as today; sign-up still succeeds (Task 2).
2. **A referred senior whose family was already paying** — no qualification, no commission, no welcome discount on a circle that already had a plan (Task 2).
3. **Welcome discount granted twice** — plan chosen twice, or holder and senior both referred: one credit per circle's first choice (Task 2).
4. **A referrer who is a companion or has no payout number** — commission lands in their debt and waits; nothing is lost (Task 2).
5. **`/tarifs` when the API is down or has no active plan** — the page renders with a contact prompt instead of an error (Task 4).

---

### Task 1: Schema, defaults, program DTO

**Files:** `prisma/schema.prisma`, migration `<ts>_referral_pricing`, `src/modules/settings/settings.defaults.ts`, `src/modules/referrals/dto/referral.dto.ts`; tests `test/settings.e2e-spec.ts`, `test/referrals.e2e-spec.ts`, `test/visits-extra.e2e-spec.ts`, `test/plans.e2e-spec.ts`.

**Produces:** `QualifyRule.FIRST_PAYMENT`; `ReferralProgram.referredDiscountPercent Int @default(0) @map("referred_discount_percent")`; `CreateProgramDto`: `referredRole` ∈ `FAMILY | SENIOR`, `qualifyRule` must be `FIRST_PAYMENT`, new optional `referredDiscountPercent` (int 0–100); defaults above.

- [ ] **Step 1: Tests** — settings defaults are 5000 and 2000; `POST /admin/referral-programs` with `referredRole: 'COMPANION'` → 400, with `qualifyRule: 'COMPANION_VISITS'` → 400, with `referredDiscountPercent: 10` and `qualifyRule: 'FIRST_PAYMENT'` → 201 and the field is returned. Existing tests that relied on the 2 500 extra-visit fee set it explicitly (`PUT /admin/settings` as super admin) in their setup; existing program fixtures move to `FIRST_PAYMENT`.
- [ ] **Step 2:** Run those files. Expected: FAIL on the new assertions.
- [ ] **Step 3:** Schema, migration (`prisma migrate diff …`, deploy dev + test, generate), defaults, DTO.
- [ ] **Step 4:** Run. Expected: PASS. **Step 5:** Commit `feat: first-payment referral rule, percent welcome discount, new default fees`.

### Task 2: Referral rules

**Files:** `src/modules/referrals/{referrals.repository,referrals.service,referrals.controller,rewards.repository,rewards.service}.ts`, `src/modules/plans/subscriptions.service.ts`; tests `test/referrals.e2e-spec.ts`, `test/referral-rewards.e2e-spec.ts`.

**Produces:**
- `ReferralsRepository.attach`: no referral when the referred is not `FAMILY`/`SENIOR`; program by exact pair, else `AFFILIATE` → referred role.
- `RewardsService`: `FIRST_PAYMENT` is the only rule evaluated; a referral whose program has another rule is left `PENDING`. `COMPANION_VISITS` code removed.
- `RewardsService.grantWelcome(circleId: string, planPriceXof: number): Promise<void>` — finds the circle's holder and senior user, takes the first non-rejected referral with a discount (holder first), credits the amount of Global Constraints. `SubscriptionsService.choose` calls it only when the senior had no subscription.
- `GET /referral-codes/:code` (`@Public`, throttled like sign-up) → `{ valid: boolean, discountPercent: number, discountXof: number }` from the active code and the `AFFILIATE` → `FAMILY` program; unknown or inactive code → `{ valid: false, discountPercent: 0, discountXof: 0 }` (200, never 404).

- [ ] **Step 1: Tests**
  - a companion registering with a code → no referral row; a family registering with a companion's code and only an `AFFILIATE→FAMILY` program → referral carries that program;
  - `FIRST_PAYMENT`: paid cycle, no visit → `QUALIFIED`, one `COMMISSION` of 10 % (3 500 on a 35 000 plan in the fixture, or 2 200 on 22 000), second and third cycles earn, fourth does not; referrer `FAMILY` → `CREDIT`, referrer `COMPANION` with profile → `CASH` in `COMPANION_PAYABLE`, attached to the next payout draft and `PAID` when sent (replaces the removed companion-bonus test);
  - **code `  nade01 ` in lower case with spaces attaches; own code → no referral; sign-up 201 in both cases**;
  - **senior referred into a circle already paid → stays `PENDING`, no welcome credit**;
  - welcome: program 10 %, holder chooses a 22 000 plan → pot 2 200, `missingXof` 19 800; **choosing again → still 2 200; holder and senior both referred → one credit (the holder's)**; fixed + percent add up;
  - `GET /referral-codes/:code`: valid → `{ valid: true, discountPercent: 10, discountXof: 0 }`; unknown → `valid: false`; no auth needed.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS, then `pnpm test:e2e` whole suite green.
- [ ] **Step 5:** Commit `feat: promo-code referrals paid on the first three paid months`.

### Task 3: Seed and README

**Files:** `src/cli/seed.ts`, `README.md`.

- Plans: upsert the three plans of Global Constraints; set `active: false` on `STANDARD_2026` and `PREMIUM_2026` when they exist; a fresh database gets its demo subscription on `ESSENTIEL_2026` (an existing demo subscription keeps its plan).
- Programs: upsert `PROMO_FAMILY_2026` (`AFFILIATE` → `FAMILY`) and `PROMO_SENIOR_2026` (`AFFILIATE` → `SENIOR`), active, terms of Global Constraints, `rewardKind` `CASH`; deactivate the three 2026 demo programs of lot 1c.
- README: update « Versements et récompenses » (promo code, 10 % × 3 months, first-payment rule, welcome percent) and the plan grid.

- [ ] **Step 1:** Implement; `pnpm db:seed` twice. Expected: no error, `GET /plans` lists exactly the three new plans, two active programs.
- [ ] **Step 2:** `pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e`. Expected: green.
- [ ] **Step 3:** Commit `chore: demo data on the new price grid and promo programs`.

### Task 4: Front

**Repo:** `Mon Companon Web`.
**Files:** `components/RegisterForm.tsx`, `app/(site)/tarifs/page.tsx`, `lib/api/contract.ts` (`ApiReferralProgram.referredDiscountPercent`, `qualifyRule` gains `FIRST_PAYMENT`, `ApiCodeCheck`), `lib/api/plans-public.ts` (`getPublicPlans(): Promise<ApiPlan[] | null>`, null on any failure), `components/dashboards/admin/ReferralAdmin.tsx`, `components/dashboards/common/ReferralCard.tsx`, `components/dashboards/proche/WellbeingCard.tsx`.

- `RegisterForm`: field « Code promo (facultatif) » for `famille` and `senior`, pre-filled from the `mc_ref` cookie, sent as `referralCode`; on blur, `GET /referral-codes/:code` → « Code valide : −10 % sur votre premier mois » or « Code inconnu : vous pouvez continuer sans. ».
- `/tarifs`: cards built from `getPublicPlans()` sorted by price, the middle one featured; each card: name, price, « N visites de 2 heures par mois », « Accompagnant vérifié », « Compte rendu après chaque visite », « Signal de bien-être » and, when `wellbeingHistory`, « Historique du bien-être et alertes de baisse ». No plan or API down → « Contactez-nous pour connaître nos formules » with the contact button. Remove every claim the product does not hold (one-off visit, trial, photos, messaging, card and bank transfer, prorata, dedicated line); payment copy says Mobile Money via the family pot. Metadata description updated.
- `ReferralAdmin`: program form offers referred role Famille/Senior, rule fixed to « Premier mois payé », field « Remise filleul (%) » ; description shows the percent.
- `ReferralCard`: « Votre code promo », share message mentions the discount; status labels: `QUALIFIED` « A payé son premier mois », `REWARDED` « Commission en cours ».
- `WellbeingCard`: « Les formules Confort et Sérénité gardent l'historique… ».

- [ ] **Step 1:** Implement; `pnpm lint`, `pnpm tsc --noEmit`, `pnpm build` (no new warning).
- [ ] **Step 2:** Browser run on dev: `/tarifs` shows the three plans with Confort featured; `/inscription?ref=<code>` pre-fills and validates the code; a new family registers with it, chooses Essentiel, and its pot shows 3 500 with 31 500 missing; the sponsor's card lists the new family. **Stop the API and reload `/tarifs`: contact prompt, no error page.**
- [ ] **Step 3:** Commit `feat: promo code at sign-up and live pricing page`.

### Task 5: Review and merge

- [ ] **Step 1:** Whole-branch review by a fresh reviewer (both repos), one fix pass, full suites green.
- [ ] **Step 2:** Merge `feature/referral-pricing` into `main` with `--no-ff` in both repos and push.
