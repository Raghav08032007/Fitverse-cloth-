# Phase 27: Launch hardening

Goal: make FitVerse safe, fast and ready for paying customers. That means security and dependency checks, privacy rights (DPDP), performance under load, reliability, an automatic deploy pipeline, a release QA checklist and business analytics.

Approved new tools (2026-12-23): Redis and redis-py (MIT), boto3 for Cloudflare R2 (Apache-2.0), k6 load tester (AGPL-3.0, laptop and CI only) and gitleaks secret scanner (MIT, laptop and CI only). k6 and gitleaks are kept outside the project in `C:\fitverse-tools`; both downloads were checked against the official checksums.

## What was built

| Part | What it does | Where |
|---|---|---|
| **Upload checks** | Every uploaded file is checked by its first bytes (never its name or stated type). Photos must be JPEG, PNG or WebP, 3D models GLB and imports CSV text. Unknown upload fields are refused. Pictures over 64 megapixels are refused before decoding (decompression bombs). The check runs when a route first reads its files, so a signed-out visitor still gets "sign in" first | `api/fitverse_api/uploads.py`, `InMemoryRequest` in `__init__.py` |
| **File storage: disk or Cloudflare R2** | One storage layer for designs, saved looks, wardrobe pictures, product photos and 3D models. With the four `R2_*` settings, files go to one **private** R2 bucket and are always served through the API, which checks who may see each one. Otherwise they stay on the server's disk, exactly as before | `api/fitverse_api/storage.py`, used by designs, looks, wardrobe, stores, place, makers, account deletion |
| **CDN cache headers** | Files anyone may see, and whose name changes when they change (shop product photos), are sent as `public, s-maxage` so Vercel's edge can keep a copy near the shopper. Live 3D models get one hour, so a withdrawn product disappears within the hour. Drafts, wardrobe photos, saved looks and design pictures are never put in a shared cache | `storage.Store.serve(cdn=True)`, `_security_headers` |
| **Redis cache and shared rate limits** | Fit Check results are cached for 30 minutes under a hash of everything they depend on: the shopper's measurements and confidence, the size chart after what returns taught us, category and fit style. Any change gives a new key, so an answer is never stale. Rate limits are shared in Redis, so several server processes count together. If Redis stops answering, both fall back to memory for 30 s instead of failing requests | `api/fitverse_api/cache.py`, `stores._fit_result` |
| **Download my data** | Account & Privacy → "Download my data" gives one JSON file with the account, every table linked to the person and links to the pictures they chose to keep. Secrets (password hashes, token hashes) are left out. The wording is in 6 languages | `GET /api/v1/me/export` (`privacy.py`), `Settings.tsx` |
| **Retention clean-up** | `python manage.py retention run` (daily Render cron) deletes:<br>- shop sign-in codes a day after they expire;<br>- tokens 30 days after they are revoked, or a week after they can no longer be refreshed;<br>- demo requests on their published schedule;<br>- finished jobs after 7 days;<br>- stray files no record points to, after a day. Only file names the app itself creates are touched | `privacy.retention_run` |
| **"We never store your photos", proven by a test** | Every feature that takes a person's photo runs end to end: Body Scan (1 and 3 photos per view), 360° turn scan, face and colour analysis, AI try-on (direct and queued), garment and accessory cut-outs, and Lens. During each run the test watches every way a file can be written (`open`, `io.open`/pathlib, `os.open`, `tempfile`). Afterwards it checks the media folder and every row of every table for picture data, raw or base64 | `api/tests/test_no_photos_kept.py` |
| **Structured logs** | In production each request is one JSON line: time, request id, method, the route *pattern* (never the real path, which can hold share tokens), status, ms and size. Never bodies, query strings, emails or IP addresses. Gunicorn's own access line, which carried the visitor's IP, is turned off when JSON logs are on. Every answer carries `X-Request-ID` for support | `api/fitverse_api/logs.py`, `gunicorn.conf.py` |
| **Background jobs with retries and a dead letter** | Emails to brands go through a job queue in MySQL (durable and backed up). Each is tried at once; on failure it retries after 30 s, 2 min, 8 min, 32 min and about 2 h, then becomes a dead letter that staff see and can retry. Two workers never take the same job (`FOR UPDATE SKIP LOCKED`), and a job left running by a dead worker is picked up again after 15 min. Finished jobs have their contents wiped. Password-reset links are never queued (they are secrets) and are still sent directly | `api/fitverse_api/jobs.py`, `mailer.py`, `manage.py jobs run`, Render worker `fitverse-jobs` |
| **Anonymous usage counts** | AI try-ons sent to the GPU are counted per day and brand page, with no user and no photo. This feeds the GPU cost report | `api/fitverse_api/usage.py`, `usage_daily` table |
| **Admin → Operations** | Waiting and failed jobs (who an email was for is never shown), retry button, cache hit rate, whether Redis is answering, disk vs R2, photo slots turned away | `admin_ops.py`, `web/src/pages/admin/LaunchTabs.tsx` |
| **Admin → Realism QA** | A checklist per release. There are 13 checks across live try-on, sizes on the body, accessories, AI try-on, Place and AR on Android/iPhone. Each says what to open and what "pass" looks like. A fail needs a note; sign-off only works when every check has passed, and a signed-off release is locked. Tours have no checks because they aren't built yet | same |
| **Admin → Analytics** | Per brand:<br>- return rate before FitVerse (orders before its first size check) vs after;<br>- sized vs other orders;<br>- buy rate with vs without a size check (90 days).<br>Across brands: size-advice accuracy by month (share of items bought in the suggested size that came back for a size reason) and AI try-on GPU cost vs revenue. Rates come with a 95% range and are hidden under 30 items. The charts can be switched to tables | same |
| **Deploy pipeline** | `.github/workflows/ci.yml`:<br>- every push runs API tests (MySQL and Redis services), migrations (upgrade, newest rolls back and re-applies), pip-audit, web type check and build, npm audit (high or worse fails) and the gitleaks secret scan;<br>- a push to `main` that passes deploys **staging** through deploy hooks;<br>- a `v*` tag on main deploys **production** (moves the `production` branch, then hooks).<br>`render.yaml`:<br>- production and staging APIs (alembic on every deploy, auto-deploy off);<br>- a jobs worker;<br>- a daily cron (retention, results email, size learning);<br>- Render Key Value for each.<br>`vercel.json`: `/api` goes to the staging API when the site's host name contains "staging" | `.github/workflows/ci.yml`, `render.yaml`, `web/vercel.json` |
| **Widget and asset headers** | `widget.js` can be loaded by shops' pages (`Cross-Origin-Resource-Policy: cross-origin`) and is kept 5 min at the edge. Place decoders get long caching. The site-wide CSP is unchanged; `frame-ancestors 'none'` is safe because the widget opens a popup, not a frame | `web/vercel.json` |
| **Secret-scan settings** | Reviewed placeholders and made-up test keys are allow-listed as exact strings only, so a real key still fails | `.gitleaks.toml` |

New tables, in migration `a7d3c91e5b20`: `jobs`, `usage_daily`, `qa_releases`, `qa_checks`.

## Problems found and fixed during testing

- **Design pictures must not be edge-cached.** A first version marked a published design's picture `public`. The Phase 10 test caught it: an unpublished or hidden design has to disappear at once, so design pictures stay private.
- **The upload check ran before sign-in** and used a generic error code. It now runs when a route first reads its files, and uses the routes' own codes (`bad_image`, `bad_model`, `bad_csv`).
- **The no-photos watcher had a gap.** It didn't see `Path.write_bytes`, the call the app uses to save files. Its own self-test caught this, and it now watches `io.open` too. It also found numba (under the cut-out tool) opening and closing an empty file to check its code-cache folder. That one case is allowed by name; no picture data is involved.
- **MySQL rounds fractional seconds, sometimes up.** A job saved "due now" could land half a second in the future and be skipped. Jobs now use "a second ago" as now.
- **Analytics ran about 7,000 queries a page** (9 per brand × 781 brands in the development database) and took longer than 5 s. It is now a handful of grouped queries: **0.38 s** for 241 active brands.
- **Phone layout:** the Analytics description overlapped the "Show as tables" button, so it couldn't be tapped. The heading area now stacks on small screens.
- **Gunicorn's access log carried visitors' IP addresses.** It is turned off in production; the app's JSON line replaces it.

## Tests and results

| Check | Result |
|---|---|
| API test suite | **788 passed**, 0 failed (730 before this phase; 58 new) |
| Hardening tests (`test_hardening.py`) | 31 passed:<br>- file-kind detection (10 cases);<br>- photo fields refuse PDF, EXE, SVG and GLB whatever the name says;<br>- sign-in comes before file checks; unknown fields refused;<br>- decompression bomb refused without decoding; model and CSV fields;<br>- R2 put/read/missing/copy/delete (botocore Stubber, no network);<br>- product photo stored on R2 and served with CDN headers, nothing on disk;<br>- cache expiry; Redis down falls back to memory; real Redis on 6380;<br>- Fit Check cached, and a new measurement or chart gives a new answer;<br>- private files never get shared-cache headers;<br>- JSON log lines contain no email, password, token, query string or IP;<br>- strange request ids are replaced;<br>- `ImageMath` is never used |
| Launch operations tests (`test_launch_ops.py`) | 17 passed:<br>- export (everything, only mine, no secrets, needs sign-in);<br>- retention (stray files only, older than a day, app names only; referenced files kept; codes and tokens expire; the command);<br>- jobs (sent and wiped; back-off 30 s → 2 min → 8 min → 32 min → 2 h then dead; staff retry; stuck job recovered; reset links never queued; finished jobs purged);<br>- staff see dead letters without the recipient;<br>- AI try-on counted per day with no user column;<br>- QA (fail needs a note; sign-off only when all pass; locked after);<br>- analytics (returns 30% before vs 10% after, with 95% ranges; accuracy; GPU cost; small samples hidden) |
| **No photos kept** (`test_no_photos_kept.py`) | **10 passed**: all 9 photo features, plus the watcher's self-test showing it catches a written photo. Zero files written, zero new media files, zero picture data in any table |
| **k6 load test**: 200 shoppers ask for an AI try-on at the same moment | On the production image (gunicorn, 8 threads) with a stand-in GPU (`ops/mock_gpu.py`, 0.15 s per job):<br>- **200/200 queued (202), 0 errors in 3,126 requests**;<br>- submit p95 **1.7 s** (goal < 5 s), average 0.98 s;<br>- **200/200 pictures returned**; queue peaked 189 deep. |
| Security scans | **gitleaks: no leaks.** 6 findings reviewed; all were placeholders or made-up test keys, allow-listed by exact string. **npm audit (shipped packages): 0.** 4 moderate remain in the installable-app build tool, development only, as in Phase 10. **pip-audit: 1 advisory, not reachable** (see risks). |
| Migrations | The new migration runs on an empty database inside the production image, and rolls back and re-applies |
| Browser tests, Phase 27 (desktop and phone) | 8/8 passed:<br>- Download my data (file name, contents, no secrets or picture data);<br>- a PDF named `.jpg` refused, a real photo accepted;<br>- request id and no-store on API answers;<br>- staff Operations, Realism QA (fail note, all pass, sign-off) and Analytics (charts and tables) |
| Browser regression | Accounts, Phase 4, 10, 11, 25 and 26 on desktop: all passed after updating the widget header test (now expects `s-maxage` and the cross-origin header). The size-aware try-on test failed once on timing and passed on re-run |
| Type check | `tsc -b` clean |

## Accuracy and precision

| Measure | Value |
|---|---|
| Upload sniffing, against 10 labelled file headers (JPEG, PNG, WebP, GLB, CSV, Hindi CSV, PDF, EXE, HEIC, GIF) | 10/10 classified as intended; 4 disguised uploads refused in the API tests, 0 real photos refused |
| No-photos storage scan | 9/9 photo features: 0 files written, 0 picture bytes in the database |
| Fit Check cache | Answers from the cache are identical to fresh ones (`first == second`); 1 computation for 2 requests; a new measurement or a new chart computed afresh (3 of 3) |
| Job retry timing | Waits within ±2 s of 30, 120, 480, 1,920 and 7,680 s; dead after exactly 6 tries |
| Analytics rates | Exact on the test data (30.0% before, 10.0% after); each true value lies inside its 95% range |
| Load test | Submit latency p50 0.98 s, p90 1.61 s, p95 1.7 s, max 1.8 s; error rate 0.00% |

## Remaining risks

1. **Pillow CVE-2026-137940** (ImageMath divide on a crafted TIFF can crash the process). There is no fixed release yet. FitVerse never uses ImageMath (a test enforces this) and refuses TIFF uploads, so it is not reachable. CI ignores this one ID only; upgrade Pillow when a fix ships.
2. **Real R2, Redis and deploy hooks need your accounts.** R2 was tested with botocore's offline stubber, and Redis with the local container. The first staging deploy should be watched (see below).
3. **Vercel edge caching of API files.** The headers are right (`s-maxage`, `CDN-Cache-Control`), but whether Vercel caches responses that come through an external rewrite should be checked after the first deploy: look for `x-vercel-cache: HIT` on a product photo.
4. **The load test used a stand-in GPU.** Queueing holds at 200 at once; how long shoppers wait depends on the real GPU's speed (200 jobs × ~8 s each ≈ 27 min for the last in line on one GPU). Show the queue position, which is already done, and add GPUs if the wait grows.
5. **An old migration (Phase 19, wording suggestions) can't be rolled back** on MySQL, because it drops an index a foreign key uses. Upgrades are fine; CI checks only that the newest migration rolls back. Fix it before anyone needs a deep rollback.
6. **Retention of stray files runs where the files are.** With R2 the daily cron sees them. With the disk option the disk belongs to the API service, so the cron finds nothing; use R2 in production.
7. **Conversion uplift is an estimate.** It covers signed-in visitors only, and shoppers who check sizes may already be keener to buy. The page says so.
8. **Legal text still has counsel placeholders** (retention periods, inactivity erasure). Unchanged from Phase 10.

## What to monitor after launch

| What | Where | Act when |
|---|---|---|
| Dead letters | Admin → Operations | Any appear: fix the mail provider or settings, then Retry |
| Oldest waiting job | Admin → Operations | Over 10 minutes: the worker is down or stuck |
| Redis answering, cache hit rate | Admin → Operations | Redis not answering, or hit rate under ~30% after the first week |
| Photo slots turned away | Admin → Operations / Health | Rising: move to a bigger Render plan (more threads) |
| 5xx and slow requests | Render logs: search `"status": 5` and `"ms":` in the JSON lines; Sentry | Any 5xx spike; p95 over 1 s on page requests |
| AI try-on queue wait and GPU cost share | Admin → Analytics | Cost share above your target margin; waits over a few minutes |
| Returns before vs after, size-advice accuracy | Admin → Analytics | Accuracy getting worse month on month: review the brand's charts and fit learning |
| Realism QA | Admin → Realism QA | Never release without a signed-off checklist |
| Secret scan, audits | GitHub Actions on every push | Any red check blocks the deploy by design |
| Backups | `ops/backup.py` restore drill (Phase 10) | Monthly drill fails |
