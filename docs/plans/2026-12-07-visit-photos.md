# Visit photos — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The companion attaches up to 5 photos to a visit in progress, the circle sees them with the report, and nothing exists without the senior's photo consent.

**Architecture:** Photos live in the visits domain (`photos.controller/service/repository`), stored through the existing `FileStorage` and validated with `detectFileType`. Consent withdrawal deletes them through a listener registered by `VisitsModule` on `ConsentsService` (same constructor-wiring as `PayoutsModule`, to avoid a module cycle). The browser downsizes before upload; images are read through the API with the visitor's session.

**Tech Stack:** NestJS 12 ESM, Prisma 7, Vitest + supertest; Next 14.

**Spec:** `docs/specs/2026-12-07-visit-photos-design.md`.

## Global Constraints

- Project rules: controller/service/repository/module/dto per domain, only repositories touch Prisma, `.js` imports, English comments on non-obvious decisions only, no new dependency, no Claude attribution in commits, one commit per task, branches `feature/visit-photos` in both repos, merge `--no-ff`.
- Upload: only the visit's companion, only while the visit is `IN_PROGRESS`, only with an active `PHOTOS` consent of the senior; JPEG or PNG by first bytes; at most `MAX_UPLOAD_BYTES` (5 MiB); at most **5** photos per visit.
- Error messages, exact: 404 `Visit not found`, 404 `Photo not found`, 409 `Visit is not in progress`, 409 `No photo consent`, 409 `Too many photos`, 400 `file is required`, 400 `File must be a JPEG or PNG`; over 5 MiB → 413 (multer).
- Storage key `visits/<visitId>/<uuid>`. A file written whose row fails is deleted; a row deleted deletes its file.
- Read access = `VisitsService.report`'s access check (circle of the visit's senior), or the visit's own companion. Response header `Cache-Control: private, no-store`, `Content-Type` = stored type.
- Revoking `PHOTOS` deletes every photo of that senior (rows and files). Revoking another consent deletes nothing.
- Browser resize: longest side 1 600 px, JPEG quality 0.85, through a canvas.

## Review Focus

1. **Sixth photo sent twice at the same time** — five rows at most, never six (Task 1).
2. **A PDF, or a file renamed `.jpg`** — refused on its bytes, nothing stored (Task 1).
3. **Someone outside the circle, or another companion, asking for a photo by id** — 404, same answer as an unknown photo (Task 1).
4. **Consent withdrawn while a visit is in progress** — photos gone, next upload refused, the visit still completes (Task 2).
5. **A photo that fails to upload on the companion's screen** — the others stay, it can be retried, and the report can still be sent (Task 3).

---

### Task 1: Photos API

**Files:** `prisma/schema.prisma` + migration `<ts>_visit_photos`; create `src/modules/visits/{photos.controller,photos.service,photos.repository}.ts`; modify `src/modules/visits/{visits.module,visits.service,missions.service}.ts`; test `test/visit-photos.e2e-spec.ts`.

**Produces:**
- Model `VisitPhoto { id, visitId → Visit (onDelete: Restrict, index), storageKey, contentType, sizeBytes, createdAt }`, table `visits.visit_photos`.
- `POST /visits/:id/photos` (`COMPANION`, `FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } })`) → 201 `{ id, createdAt }`.
- `DELETE /visits/:id/photos/:photoId` (`COMPANION`) → 204.
- `GET /visits/:id/photos/:photoId` (`FAMILY`, `SENIOR`, `COMPANION`) → `StreamableFile`.
- `PhotosService.listFor(visitId): Promise<{ id: string; createdAt: Date }[]>` (oldest first) and `PhotosService.deleteForSenior(seniorId): Promise<void>`.
- `GET /visits/:id/report` gains `photos: { id, createdAt }[]`; each item of `GET /companions/me/visits` gains `photoConsent: boolean` and `photos: { id }[]` (empty unless `IN_PROGRESS`).

The count check and the insert run in one transaction under `pg_advisory_xact_lock(hashtext('visit-photos:' || visitId))`.

- [ ] **Step 1: Tests** (fixtures: `visitInProgress`, a 1×1 PNG and a JPEG header as buffers, `PUT /seniors/:id/consents/PHOTOS` by the holder)
  - uploads a PNG: 201, row with `contentType: 'image/png'`, file readable back byte for byte by the holder, the senior's account and the companion; header `cache-control: private, no-store`;
  - no consent → 409 `No photo consent`; visit `CONFIRMED` or `DONE` → 409 `Visit is not in progress`; another companion → 404 `Visit not found`;
  - **a PDF buffer and a text buffer named `a.jpg` → 400 `File must be a JPEG or PNG`, no row, nothing under the storage key prefix**; no file → 400;
  - five uploads pass, the sixth → 409 `Too many photos`; **two uploads sent together when four exist → exactly five rows**;
  - **a family outside the circle and another companion get 404 `Photo not found` / `Visit not found` on GET; a photo id of another visit under this visit's URL → 404**;
  - delete by the companion → 204, GET → 404, file gone; delete after completion → 409;
  - report lists the photos oldest first; the companion's visit list shows `photoConsent` and the photos of the visit in progress.
- [ ] **Step 2:** `pnpm test:e2e test/visit-photos.e2e-spec.ts`. Expected: FAIL (routes missing).
- [ ] **Step 3:** Schema, migration (`prisma migrate diff …`, deploy dev + test, generate), implementation.
- [ ] **Step 4:** Same command. Expected: PASS. Then `pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e`. Expected: green.
- [ ] **Step 5:** Commit `feat: visit photos behind the senior's consent`.

### Task 2: Consent withdrawal

**Files:** `src/modules/consents/consents.service.ts`, `src/modules/visits/visits.module.ts`; tests `test/visit-photos.e2e-spec.ts`, `README.md`.

**Produces:** `ConsentsService.onRevoked(listener: (seniorId: string, type: ConsentType) => Promise<void>): void`, called after a revoke is stored; `VisitsModule`'s constructor registers `(seniorId, type) => type === 'PHOTOS' ? photos.deleteForSenior(seniorId) : undefined`.

- [ ] **Step 1: Tests** — revoking `PHOTOS` removes the rows and the files of every visit of that senior, and the report then lists `photos: []`; revoking `WELLBEING` leaves them; **revoked during a visit in progress: the next upload → 409 `No photo consent`, and `POST /visits/:id/complete` still → 200**; photos of another senior are untouched.
- [ ] **Step 2:** FAIL. **Step 3:** Implement; README section « Photos de visite » (rules, routes, limits). **Step 4:** PASS, whole suite green.
- [ ] **Step 5:** Commit `feat: withdrawing the photo consent deletes the photos`.

### Task 3: Front

**Repo:** `Mon Companon Web`.
**Files:** `lib/api/contract.ts` (`ApiVisitReport.photos`, `ApiMission.photoConsent`, `ApiMission.photos`), `lib/api/visits.ts` and `lib/api/missions.ts` (mapping), create `lib/images/downscale.ts` (`downscale(file: File): Promise<Blob>`), `components/UploadZone.tsx`, `components/dashboards/accompagnant/ReportForm.tsx`, `components/dashboards/shared.tsx` (`ReportCard`), `components/dashboards/proche/PlanCard.tsx` (consent switch), `lib/api/errors.ts` (French for the new messages).

- `UploadZone` takes `{ visitId, initial: { id }[] }`: each chosen file is downscaled then posted alone; per-photo state « envoi… », sent, or « échec — réessayer »; remove calls DELETE; the picker is disabled at 5. It never blocks the report's submit button.
- `ReportForm` shows the zone only when `photoConsent`; otherwise the line « Le senior n'a pas autorisé les photos. ».
- `ReportCard` shows real photos (`/api/v1/visits/:visitId/photos/:id`, plain `<img>`: same-origin, session cookie) and opens one full size in the existing `Modal`; mock seeds are no longer read.
- Consent: a « Photos des visites » switch next to the wellbeing one (`PUT`/`DELETE /seniors/:id/consents/PHOTOS`); turning it off asks « Les photos déjà prises seront supprimées. Continuer ? » through the existing modal, never `window.confirm`.

- [ ] **Step 1:** Implement; `pnpm lint`, `pnpm tsc --noEmit`, `pnpm build` (no new warning).
- [ ] **Step 2:** Browser run on dev: holder turns the consent on; companion checks in, adds two photos (one a large phone-size JPEG), removes one, sends the report; holder opens the report and the photo in full size; **with the API stopped mid-visit, an upload shows « échec — réessayer » and works again once the API is back**; holder turns the consent off, the report shows no photo.
- [ ] **Step 3:** Commit `feat: visit photos for companions and families`.

### Task 4: Review and merge

- [ ] **Step 1:** Whole-branch review by a fresh reviewer (both repos), one fix pass (red test first), full suites green.
- [ ] **Step 2:** Merge `feature/visit-photos` into `main` with `--no-ff` in both repos and push.
