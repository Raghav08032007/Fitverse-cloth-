# Phase 10 · Launch readiness: report

FitVerse can now be deployed: a production API container for Render, the website on Vercel, MySQL on Aiven, with forgot password, a security review, backups that are tested by restoring, a load test, and draft legal documents. Deploying itself needs your accounts; [go-live.md](go-live.md) is the step-by-step guide.

## What was built

| Feature | What it does |
|---|---|
| Production server | Pinned packages; gunicorn (1 process, 8 threads); a Docker image with every AI model inside it (6.7 GB); `render.yaml` (Singapore, Pro, 5 GB disk, migrations before each deploy); `vercel.json` (`/api` forwarded to Render, security headers) |
| Start-up safety check | In production the API refuses to start with a weak `SECRET_KEY`, a non-https `WEB_ORIGIN`, non-Secure cookies, or a database on the same machine. The error lists exactly what to fix |
| Visitor IP behind proxies | `PROXY_HOPS=2` reads the real visitor IP behind Vercel and Render, so rate limits apply to each person, not to everyone at once. `GET /api/v1/health/ip` checks it after deploying |
| Security headers | API: `nosniff`, `X-Frame-Options: DENY`, CSP `default-src 'none'`, `Cache-Control: no-store` (never `public`), HSTS in production. Website: a strict Content-Security-Policy, HSTS, Permissions-Policy (camera and location only for FitVerse itself), no framing |
| Forgot password | `/forgot-password` sends a link that works once and for 30 minutes. It never reveals whether an email has an account, is limited to 5 per hour per email, and signs out every other device after the reset |
| GPU features on/off | AI photo try-on and the 3D body appear only when `TRYON_URL` / `BODY3D_URL` are set; in production they stay hidden until a GPU server exists |
| Map provider switch | `VITE_TILE_URL` / `VITE_TILE_ATTRIBUTION` (e.g. MapTiler); OpenStreetMap's own servers stay for development only |
| Error alerts (optional) | Sentry, scrubbed before sending: no request bodies, cookies, auth headers, IPs, query strings or user details |
| Photo-job limiter | At most `HEAVY_JOBS` (2) AI photo jobs at once, each on one CPU core; others wait up to 20 s, then get "busy, try again in a few seconds" (503 + Retry-After) instead of holding a server thread |
| Backups | `ops/backup.py`: back up, restore, and a **restore drill** that restores into a scratch database and compares every table's row count and checksum |
| Load test | `ops/loadtest.py`: virtual visitors, each with their own IP, doing a realistic mix of reads, writes and photo uploads |
| Legal drafts | [Privacy Policy](legal/privacy-policy.md) and [Terms of Use](legal/terms.md) for India's DPDP Act 2023 and DPDP Rules 2025, shown at `/privacy` and `/terms`, linked from sign-up and the footer |
| Go-live guide | [go-live.md](go-live.md): accounts, deploy, a 9-point check, monitoring, backups, when to grow |

## Problems found by testing the real production container

The tests on Windows (development mode) were all green, but running the **actual production image** found five problems that would have hit real users. All are fixed and covered by tests.

| # | Problem | Effect if launched | Fix |
|---|---|---|---|
| 1 | MediaPipe needs the `libEGL` / `libGLES` system libraries, missing from the slim base image | Every body scan, wardrobe photo and face analysis failed with "Something went wrong" (500) | Added `libegl1 libgles2` to the image |
| 2 | The catch-all error handler swallowed exceptions before Sentry saw them | Error alerts would never have fired | The handler sends them to Sentry itself, and logs the traceback (test added) |
| 3 | BiRefNet (sharpest cut-out, for shop product photos) needs 6.7–11.6 GB of RAM on a CPU | The server would have been killed for running out of memory on the first shop photo | Production uses u2net for it (`CUTOUT_BEST`); BiRefNet stays available for a 16 GB or GPU server |
| 4 | ONNX Runtime's memory pool keeps the largest photo's working memory for ever | Memory crept up per model | Pool off for every model: u2net 1.15 → 0.73 GB, IS-Net 1.66 → 0.98 GB, same speed |
| 5 | Photo jobs used every CPU core | 2% photo uploads made every page slow (p95 8 s at 50 visitors) | One core per photo job, at most 2 at once, and a fair queue (see load test) |

Two more problems were found by the **restore drill** and the **disk check**:

| # | Problem | Fix |
|---|---|---|
| 6 | `mysqldump` writes `FLOAT` columns with 6 digits, so 300 measurement rows came back slightly different (159.44342 → 159.443) | Measurements are stored with 6 significant digits (0.001 cm, far below measurement error), on save and by a migration for existing rows. The drill now matches exactly |
| 7 | A new Render disk may belong to root, and the API runs as a normal user, so it could not have created its picture folders | A small entrypoint gives the disk to the app user, then drops root before starting the server (tested with a root-owned volume) |

## Accuracy and precision

### Memory (production container, every model loaded)

| Measured | Before | After |
|---|---|---|
| Peak memory: scan, wardrobe photo, try-on cut-out, face analysis, shop product photo, 4 photos at once | **9.1 GB** | **2.2–2.4 GB** |
| Idle after start | 0.4 GB | 0.1–0.2 GB (models load in the background right after start) |
| First wardrobe photo after a deploy / warm | — | 4.1 s / 1.0 s |

Per model, peak RAM in its own process:

| Model | Memory pool on | Memory pool off (used) |
|---|---|---|
| u2net | 1,148 MB | **730 MB** |
| IS-Net | 1,663 MB | **979 MB** |
| BiRefNet-lite | killed (out of memory) | 6,748 MB → not used in production |

So the Render plan is **Pro (4 GB)**, not Standard (2 GB).

**What production loses:** shop product photos are cut out by u2net (garment IoU **98.6%**) instead of BiRefNet (**99.9%**), measured on 24 photos in Phase 5. The difference is fine hair-thin edges. Trial Room, wardrobe and Lens already used u2net.

### Load test (2 CPUs, 4 GB — the same as Render Pro; database on the same laptop)

The mix: 30% product page with "your size", 15% session, 15% my measurements, 12% trends, 12% wardrobe, 8% Fit ID, 6% saving measurements, 2% **wardrobe photo uploads** (cut-out + tagging). Each visitor signs up at the start (password hashing is deliberately slow), then clicks every 0.2–1 s for 30 s. That is a much heavier load than real visitors, who read a page for many seconds.

Final settings (`ORT_THREADS=1`, `HEAVY_JOBS=2`, 8 threads):

| Visitors at once | Requests/s | p50 | p95 | p99 | Photo upload p50 | Errors |
|---|---|---|---|---|---|---|
| 10 | 12.9 | 43 ms | 204 ms | 2.0 s | 2.5 s | 0 |
| 25 | 23.8 | 121 ms | 1.3 s | 6.3 s | 6.3 s | 0 |
| 50 | 21.3 | 1.5 s | 3.7 s | 4.4 s | 4.4 s | 0 |
| 100 | 24.0 | 3.2 s | 4.9 s | 5.3 s | 7.7 s | 0 |

**0 errors in 2,702 requests**, including 100 visitors at once. Without photo uploads, 50 visitors get **61 requests/s at a 36 ms median**.

Before the fixes, the same test gave p95 3.6 s at 25 visitors and 8.2 s at 50 (p99 28 s), with photo uploads taking up to 70 s. One photo slot (`HEAVY_JOBS=1`) was also tried. It halved page medians at 50 visitors but made photo jobs wait 15–22 s and raised p95, so 2 stays the default.

Laptop runs vary by about ±30% from run to run; treat these as orders of magnitude. **Reading the table:** up to about 25 people clicking at the same moment, FitVerse feels instant. 50–100 at once still works, just slower. A few thousand visitors a day is usually well under 25 at once.

### Backups

| Drill | Result |
|---|---|
| Back up the development database (37 tables, 2,257 rows) | 95 KB compressed |
| Restore into a scratch database | 5.1 s |
| Compare row count and checksum of every table | **37 / 37 match** (after fix 6; before: 36 / 37) |

### Security review

| Check | Result |
|---|---|
| Every API route (167 method + path pairs) called without signing in | **122 require sign-in**; the other **45** are on a reviewed public list (sign-in itself, shop pages, shared board links, Fit ID's OAuth endpoints, public catalogues). A test fails if a new route is open without being reviewed |
| Every route called signed in with empty, wrong-type and list bodies | **0 server errors** (all answer 4xx) |
| One person trying another's wardrobe item, occasion and design ids (12 actions) | **12 / 12 refused** (403 / 404), and nothing of Asha's shows up in Ravi's lists |
| Uploads that are not pictures (PHP, SVG with a script, HTML) | All refused |
| Media path tricks (`../`, encoded `%2e%2e`, absolute paths) | All refused; nothing outside the media folder is served |
| Lens (fetching links people paste) | Already guarded: http/https on ports 80/443 only, every address must be public (blocks the cloud metadata address and private networks), redirects checked hop by hop, size and time limits. **Known gap:** DNS rebinding (a domain that answers with a public address for the check and a private one for the fetch). Low risk on Render (no private services next to the API); fix later by pinning the checked address |
| Cross-site request forgery | Writes need JSON or the upload header (cross-site forms can send neither), plus `SameSite=Lax` cookies |
| Packages with known vulnerabilities | `pip-audit`: **0** (after upgrading `setuptools` in the image). `npm audit --omit=dev`: **0**; 4 moderate, development-only (the installable-app build tool) |
| Secrets in the code | **0** found. `.gitignore` now also covers `.env.*` files (a map key in `.env.production.local` would otherwise have been committed) |
| Server runs as | A normal user (uid 10001), never root (checked inside the container) |
| Crash details shown to visitors | None (a test checks that "libEGL…" never reaches the visitor) |

### Forgot password

| Check | Result |
|---|---|
| Link sent, works once, new password works, old one doesn't | Pass (API and browser, desktop and phone) |
| Same answer for an email with and without an account | Pass (no way to find out who has an account) |
| Expired (30 min), forged (other key), mangled links | All refused with a clear message |
| 6th request in an hour for one email | Refused (429) |
| Other devices signed out after a reset | Pass |

## Tests

| Suite | Result |
|---|---|
| API (pytest) | **342 passed** (317 before; +19 launch, +6 security) |
| Browser, Phase 10 (desktop + phone) | **18 passed**: forgot password, GPU features hidden, every main page under the production Content-Security-Policy with 0 violations, widget and no framing, Privacy Policy and Terms |
| Browser, live camera under the production CSP | **Passed**: pose, lipstick and hair colour, more than 5 fps, 0 violations |
| Full browser regression (desktop, phone, live camera) | **162 passed, 6 skipped by design, 1 failed then passed** (39 min). The one: the production-CSP camera test drew 4.4 frames/s against a 5 minimum at the end of the long run on a busy laptop (0 CSP violations); rerun alone, it passed. The Phase 6 camera test right after measured 25–35 frames/s |
| Production container | Health, features, IP behind 2 proxies, headers, non-root user, root-owned disk: all pass |

## Limits and what is left

- **Deploying needs your accounts** (Render Pro, Aiven, Vercel Pro, an email provider, MapTiler with a commercial plan, optionally Sentry). Follow [go-live.md](go-live.md).
- **The legal documents are drafts.** A lawyer must review them and fill in every `[bracket]`: company, address, Grievance Officer, log retention period.
- **One server, not several.** Rate limits and the AI try-on job list live in memory. Growing beyond one server needs Redis first (a code change, not done).
- **DNS rebinding in Lens** (see above).
- **Shop product photos use the u2net cut-out** in production (98.6% vs 99.9% IoU) unless you run a 16 GB or GPU server.
- The load test ran on a laptop with the database on the same machine. On Render plus Aiven, each database query adds about 1–3 ms of network time (both in Asia); the numbers should be re-checked after deploying (`python ops/loadtest.py --base https://a-test-copy`).
- The first photo job after a deploy can take up to about a minute on 2 CPUs while the models finish loading in the background. Pages are not affected.
