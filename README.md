# FitVerse

An online trial room and fit profile for Indian shoppers and brands. Measure once, fit everywhere.

## Run it (every time)

Open **Docker Desktop** first, then three terminals in VS Code:

```bash
# 1. Database (MySQL 8.4 on port 3317)
cd f:\viga
docker compose up -d

# 2. API (port 5100)
cd f:\viga\api
.venv\Scripts\python wsgi.py

# 3. Website (port 5180)
cd f:\viga\web
npx vite --host 127.0.0.1
```

Optional, for photo-realistic AI try-on (RTX GPU): double-click `C:\fitverse-ai\start-fashn.bat` (FASHN VTON, the default) or `start-leffa.bat` (Leffa). Run only one: a 6 GB GPU fits one engine. `TRYON_URL` in `.env` picks which one FitVerse uses (5201 FASHN, 5200 Leffa).
The FASHN engine also does **Old clothes away** for the Live Trial Room's photo mode (clears your own clothes peeking out around the new garment). It needs LaMa (Apache-2.0, about 200 MB) next to the service; without it the try-on still works and photos stay as they are:
```
mkdir f:\viga\ai-cloud\lama
curl -L -o f:/viga/ai-cloud/lama/big-lama.pt https://github.com/enesmsahin/simple-lama-inpainting/releases/download/v0.1.0/big-lama.pt
```

Optional, for "Show my 3D body" (CPU is fine): double-click `C:\fitverse-ai\start-anny.bat` (Anny 3D body, port 5202).

Open **http://127.0.0.1:5180** in Chrome:
- `/trial-room`: Live Trial Room (no account needed); the Accessories tab has glasses, jewellery, watches and Frame Fit; the Hair & makeup tab has lipstick, kajal, eyeliner, eyeshadow, blush, bindi and hair colour
- `/studio/scan`: Body Scan (sign in first)
- `/studio/measurements`: My Measurements and your sizes
- `/studio/style`: Colours That Suit You (skin tone, undertone, your colours, Face Shape Tips)
- `/studio/looks`: Complete Look (suggested makeup and jewellery for an outfit; saved looks, compare, Family Board)
- `/studio/designs`: Design Studio (design a kurta, kurti, blouse, shirt or A-line dress; 3D view; spec sheet in Tamil and English; try it on)
- `/trends`: Trend Board (vote, remix and report community designs; no account needed to look)
- `/tailors`: Tailor Connect (tailors near you on a map, by location or pincode; book stitching or an alteration)
- `/studio/orders`: My orders (order tracking, messages, rating); `/studio/tailor`: Tailor Desk (open your shop, handle orders)
- `/studio/bulk`: Bulk Fitting (one link and QR code sizes a school, hospital or office; totals and a CSV); people open `/size/<code>` on their phone
- `/shop`: Creator Shop (buy designs from their designers, paid directly); `/studio/requests`: requests from brands, sales and purchases
- `/brand/maker`: Maker Network (brands ask designers to produce Trend Board designs and get graded spec sheets)
- `/brand`: Brand Hub (products, QR Trial Tags, keys and widget, return desk, insights, Fit ID & plugins)
- `/studio/fit-id`: My Fit ID (shops that can see your size, what they read, take access back; join the India Size Report)
- `/size-report`: India Size Report (how Indian bodies spread across sizes, by region; private and opt-in)
- `/fitid/authorize`: the "Allow this shop to see your size?" page shops send you to
- `/demo-store.html`: a test store page for the "Find my size" widget
- `/lens`: FitVerse Lens (Chrome extension download; on phones, Share → FitVerse from the installed app)
- `/forgot-password`, `/reset-password`: forgot password by email (in development the link is printed in the API's log)
- `/privacy`, `/terms`: Privacy Policy and Terms of Use (drafts for legal review, from `docs/legal/`)

Installable app: on a phone, open the site in Chrome and choose **Install app** (or "Add to Home screen"). The service worker is built only in production: `cd web && npm run build && npx vite preview --host 127.0.0.1` serves it on **http://127.0.0.1:5181**.

## First-time setup (once)

```bash
cd api
python -m venv .venv && .venv\Scripts\pip install -r requirements.txt
mkdir models
curl -L -o models/pose_landmarker_heavy.task https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/latest/pose_landmarker_heavy.task
curl -L -o models/face_landmarker.task https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task
curl -L -o models/selfie_multiclass_256x256.tflite https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite
# My Wardrobe auto-tagging: FashionCLIP (MIT), official ONNX export, ~600 MB
mkdir models\fashion-clip
curl -L -o models/fashion-clip/model.onnx https://huggingface.co/patrickjohncyh/fashion-clip/resolve/main/onnx/model.onnx
curl -L -o models/fashion-clip/tokenizer.json https://huggingface.co/patrickjohncyh/fashion-clip/resolve/main/onnx/tokenizer.json
# Arm outline for photo mode (SAM 2.1 tiny, Apache-2.0, about 155 MB; optional: without it photos draw as before)
mkdir models\sam2.1-hiera-tiny\onnx
curl -L -o models/sam2.1-hiera-tiny/onnx/vision_encoder.onnx https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX/resolve/main/onnx/vision_encoder.onnx
curl -L -o models/sam2.1-hiera-tiny/onnx/vision_encoder.onnx_data https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX/resolve/main/onnx/vision_encoder.onnx_data
curl -L -o models/sam2.1-hiera-tiny/onnx/prompt_encoder_mask_decoder.onnx https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX/resolve/main/onnx/prompt_encoder_mask_decoder.onnx
curl -L -o models/sam2.1-hiera-tiny/onnx/prompt_encoder_mask_decoder.onnx_data https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX/resolve/main/onnx/prompt_encoder_mask_decoder.onnx_data
.venv\Scripts\alembic upgrade head

cd ..\web
npm install          # also copies MediaPipe and downloads the in-browser models
```

Secrets live in `.env` at the repo root (copy `.env.example`). The background-removal model (u2net) downloads itself on first use.

Staff access to the admin console (`/admin`) is given only from the server: `cd api && .venv\Scripts\python manage.py admin grant you@example.com` (also `revoke`, `list`). Without Razorpay keys, development uses a built-in payment simulator at `/dev/razorpay/...`.

## Tests and accuracy

```bash
cd api && .venv\Scripts\python -m pytest              # API: 342 tests (test database)
cd api && .venv\Scripts\python eval_phase0.py         # Phase 0 accuracy / precision
cd api && .venv\Scripts\python eval_phase1.py <dir>   # Phase 1 accuracy / precision (+ real photos in <dir>)
cd api && .venv\Scripts\python eval_phase2.py         # Phase 2 size accuracy and Fit Verified precision
cd api && .venv\Scripts\python eval_phase3.py <dir>   # Phase 3 AI try-on speed and quality (Leffa service running)
cd api && .venv\Scripts\python eval_phase4.py test    # Phase 4 tagging, planner precision, packing (see report for the photo set)
cd api && C:\fitverse-ai\venv-anny\Scripts\python eval_scan360.py 200   # 360° scan vs 2 photos on 3D bodies (Anny)
cd api && .venv\Scripts\python eval_accessory.py test     # Phase 5 accessory type accuracy (labelled photos, see report)
cd api && .venv\Scripts\python eval_look.py tone eval_data/looks_holdout/labels_holdout.json eval_data/looks_holdout   # Phase 6 skin tone (held out)
cd api && .venv\Scripts\python eval_look.py light eval_data/looks   # skin tone under warm, cool, dim and bright light
cd api && .venv\Scripts\python eval_look.py shape eval_data/looks   # face shape stability
cd api && .venv\Scripts\python eval_design.py           # Phase 7 Describe it: per-setting precision / recall (dev + held out)
cd api && .venv\Scripts\python eval_phase8.py           # Phase 8 nearby-search precision / recall, Bulk Fitting size accuracy (simulation)
cd api && .venv\Scripts\python eval_phase9.py           # Phase 9 Size Report accuracy and privacy attacks, Fit ID attack battery
cd api && .venv\Scripts\python eval_phase13.py > ..\docs\eval-phase13.json   # Phase 13 returns-avoided statistics, sales import, month edges, monthly email
cd api && .venv\Scripts\python eval_phase14.py > ..\docs\eval-phase14.json   # Phase 14 size advice learning (simulated brands), return reasons, Size Translator
cd api && .venv\Scripts\python eval_phase15.py > ..\docs\eval-phase15.json   # Phase 15 Tamil and Hindi: every web dictionary, server messages, fit sentences, scan notes, return reasons
cd api && .venv\Scripts\python eval_phase16.py > ..\docs\eval-phase16.json   # Phase 16 Telugu, Kannada and Malayalam: the same checks, plus letters from a neighbouring script
cd api && .venv\Scripts\python eval_phase17.py > ..\docs\eval-phase17.json   # Phase 17 brands' published size charts: copying, your size, learning from reports, mistakes caught
cd api && .venv\Scripts\python eval_phase18.py                                   # Phase 18 wording review: line ids, wording checks, tapping (writes docs/eval-phase18.json; run e2e/phase18.spec.ts first for tapping)
cd api && .venv\Scripts\python eval_phase19.py                                   # Phase 19 server sentences: ids, nothing changed, checks, approved wording reaches shoppers, review marks (writes docs/eval-phase19.json)
cd api && .venv\Scripts\python eval_phase20.py                                   # Phase 20 Shopify connection: orders, refunds, returns and reasons by webhook, by the 60-day import and by CSV, forged webhooks (writes docs/eval-phase20.json)
cd web && npx playwright test e2e/phase21-eval.spec.ts --project=desktop       # Phase 21 Lens on 45 stand-in store pages (writes docs/eval-phase21.json)
docker run --rm -v "F:/viga/plugins/woocommerce:/w" -w /w php:8.3-cli php tests/eval_phase22.php host.docker.internal   # Phase 22: 500 WooCommerce orders through plugin 1.2 and 1.1 (then:)
cd api && .venv\Scripts\python eval_phase22.py                                   # scores both against what happened (writes docs/eval-phase22.json)
cd api && .venv\Scripts\python eval_phase23.py                                   # Phase 23: the plugin in a real WooCommerce shop (plugins/woocommerce/realshop; writes docs/eval-phase23.json)
cd api && .venv\Scripts\python seed_size_report.py      # 300 synthetic opted-in people so /size-report has data (--clear removes them)
docker run --rm -v "F:/viga/plugins/woocommerce:/w" -w /w php:8.3-cli php tests/run.php host.docker.internal   # WooCommerce plugin vs the live dev site (89 checks)
cd api && .venv\Scripts\python import_pincodes.py --api # load India pincodes (needs DATA_GOV_IN_KEY in .env; or --csv <file>)
cd web && npx playwright test                         # browser: desktop, phone, fake camera, physics, installable app (builds and serves :5181)
cd api && .venv\Scripts\pip-audit -r requirements.txt   # known vulnerabilities in the pinned packages
python ops/backup.py drill                            # back up, restore into a scratch DB, compare every table (needs Docker)
python ops/loadtest.py --base http://localhost:10000  # load test against the production container
```

Reports: [Phase 0](docs/phase-0-loom-report.md), [Phase 1](docs/phase-1-report.md), [Phase 2](docs/phase-2-report.md), [Phase 3](docs/phase-3-report.md), [Phase 4](docs/phase-4-report.md), [360° scan & turning](docs/scan360-turn-report.md), [Phase 5](docs/phase-5-report.md), [Phase 6](docs/phase-6-report.md), [Phase 7](docs/phase-7-report.md), [Phase 8](docs/phase-8-report.md), [Phase 9](docs/phase-9-report.md), [Phase 10](docs/phase-10-report.md), [Phase 11](docs/phase-11-report.md), [Phase 12](docs/phase-12-report.md), [Phase 13](docs/phase-13-report.md), [Phase 14](docs/phase-14-report.md), [Phase 15](docs/phase-15-report.md), [Phase 16](docs/phase-16-report.md), [Phase 17](docs/phase-17-report.md), [Phase 18](docs/phase-18-report.md), [Phase 19](docs/phase-19-report.md), [Phase 20](docs/phase-20-report.md), [Phase 21](docs/phase-21-report.md), [Phase 22](docs/phase-22-report.md), [Phase 23](docs/phase-23-report.md).

**Going live:** follow [docs/go-live.md](docs/go-live.md) (Render for the API, Aiven for MySQL, Vercel for the website). Production container locally: `docker build -t fitverse-api api` and run it with `FLASK_ENV=production` (see the guide).

The Lens Chrome extension source is in `web/lens-extension/` (zipped to `web/public/fitverse-lens.zip`). Shop plugins: `plugins/woocommerce/fitverse-woocommerce/` (GPL-2.0-or-later) and `plugins/shopify/fitverse-shopify/` (theme app extension), zipped to `web/public/plugins/`.

## Layout

| Path | What |
|---|---|
| `api/fitverse_api/` | Flask app: auth, measurements, cloth cut-out |
| `api/fitverse_api/measure/` | Pose and outline detection, measurement geometry, height estimate, garment cut-out, synthetic test bodies |
| `api/migrations/`, `api/tests/` | Database migrations, pytest suite |
| `web/src/pages/` | Landing, Join, SignIn, Studio, Body Scan, My Measurements, Trial Room, Account & Privacy |
| `web/src/lib/` | API client, capture checks, cloth engine (`garmentWarp.ts`), compositor (light, shadows, hands in front), sizes |
| `web/e2e/` | Playwright tests and public-domain test photos |
| `docs/` | Phase reports, market strategy, product blueprint, go-live guide, `legal/` drafts |
| `ops/` | Backup / restore drill and load test scripts |
| `api/manage.py` | Server commands (admin access) |
| `api/Dockerfile`, `render.yaml`, `web/vercel.json` | Production: API container for Render, website on Vercel |

## Phases

| # | Name | Status |
|---|---|---|
| 0 | Accounts & Privacy | Done |
| 1 | Body Scan & Live Trial Room | Done |
| 2 | Fit Check & Stores (QR Trial Tag, Fit Verified, brand widget) | Done |
| 3 | Realistic Try-On (AI photo try-on, FitVerse Lens) | Done |
| 4 | Wardrobe & Occasions (My Wardrobe, Occasion Planner, Family Board) | Done |
| 5 | Accessory Try-On (glasses, earrings, necklaces, watches, rings, bangles, nose pin, maang tikka, Frame Fit) | Done |
| 6 | Complete Look (Colours That Suit You, Face Shape Tips, Hair & makeup, saved looks) | Done |
| 7 | Design Studio (Design Studio, Describe it, Try Your Design, Spec Sheet, Trend Board) | Done (paper pattern: FreeSewing not selected) |
| 8 | Tailor & Maker Network (Tailor Connect, order tracking, Maker Network, Bulk Fitting, Creator Shop) | Done |
| 9 | Fit ID Everywhere (Fit ID consent, WooCommerce plugin, Shopify extension, installable app, India Size Report) | Done (Android app wrap: needs Android Studio) |
| 10 | Launch readiness (production server, security review, forgot password, backups, load test, Privacy Policy and Terms drafts, go-live guide) | Done (deploying needs your accounts: see docs/go-live.md) |
| 11 | Run the business (brand plans and 14-day trial, Razorpay subscriptions, GST invoices, plan limits and upgrade prompts, admin console: brands and billing, support lookup, moderation, health and numbers) | Done (live payments need Razorpay KYC and your CA's GST check: see docs/go-live.md 5b) |
| 12 | Win brands (For brands sales page with live size demo and pricing, Book a demo, sign up as a brand, set-up checklist, invite a brand: 30-day trial and a free month) | Done |
| 13 | Brand results (monthly Results page and email: size checks, sales from sized shoppers, returns avoided with a 95% range, sizes missing; sales in by WooCommerce plugin 1.1, Shopify CSV or API) | Done |
| 14 | Size advice learns (each brand's advice tuned from its own returns, with the brand in charge; Size Translator: your size from one you wear in another brand; My sizes) | Done |
| 15 | Tamil and Hindi (the shopper side in English, தமிழ் and हिन्दी with a switch: sign-up, Studio, Body Scan with voice guide, Trial Room, product pop-up and widget, Size Translator, My sizes, Fit ID; fit sentences, errors, scan notes and the reset email from the server; return reasons typed in Tamil or Hindi) | Done |
| 16 | Telugu, Kannada and Malayalam (six languages for shoppers, with a language menu in the menu bar and six pills on Settings; every shopper screen, server sentences, errors, scan notes, the reset email, the widget badge, and return reasons typed in the three languages or in English letters) | Done |
| 17 | Your size at other brands (brands' published size charts copied by hand with their source and date; your size, a second size when you're between two, and how it fits, on My sizes; women's/men's filter; tell us what you wear there, which teaches the chart; the charts in the Size Translator; an admin console to paste, check and publish charts) | Done |
| 18 | Wording review mode (reviewers named by staff tap any text in the app and suggest better wording in their language, with live checks that keep every blank and bold mark; staff approve, edit or decline with a reason in Admin → Wording; approved wording reaches everyone with no release and can be undone) | Done |
| 19 | Server sentences in wording review (error messages, fit sentences, the "runs small" note, Body Scan notes, measurement names and the reset email: reviewers tap them on screen or find them under Messages & emails, staff approve them in Admin → Wording, and shoppers get them at once; English fit sentences now come from the same reviewable parts) | Done |
| 20 | Shopify connection (brands press Connect Shopify in Brand Hub → Results; orders, refunds, returns and their reasons then arrive by themselves as signed webhooks, and "Bring in the last 60 days" reads past orders; no customer details read; a pretend Shopify for development) | Done |
| 21 | Lens works on every store (Lens 1.1 fetches the product picture in the shopper's browser and hands it to the Trial Room, so stores that refuse other websites like H&M work; Share → FitVerse on phones; paste or drop a picture in the Trial Room) | Done |
| 22 | WooCommerce orders (plugin 1.2 sends each order whole, with its refunds and reasons, whenever it changes, and again if FitVerse can't be reached; full and money-only refunds count; cancelled, failed and binned orders are removed; "Send the last 60 days of orders" brings in past orders; order limits counted per shop) | Done |
| 23 | Real WooCommerce test shop (WordPress + WooCommerce in Docker, test only; 21 shop scenarios and 120 random orders through real WooCommerce on both order storages; found and fixed 3 plugin problems: WooCommerce's own refund wording, a deleted refund on a Refunded order, orders restored from the bin) | Done |
| 24 | Real-shop trial kit (Brand Hub → Results shows whether the WooCommerce shop is sending orders: last order, orders and returns in 7 days, plugin version, refusals with FitVerse's reason, quiet shops, test keys; plugin "Check connection" button; public step-by-step guide at /guides/woocommerce for the shop's web developer) | Done |
| 25 | Place mode, core (furniture and appliances in 3D at true size: brand uploads a GLB, the browser fixes units, orientation and centring, FitVerse measures it and the brand approves; product page with size lines, working doors, drawers, screens and lamps, colours and info points; See it in your room (AR, size locked); room planner at /room where products stop at walls and each other, door swing areas, TV size advice, save and share, Shop this room) | Done |
| 26 | Size-aware live try-on (in the live Trial Room each size of a brand product is drawn to its real measurements on the shopper: chest, waist and hip widths, shoulder seam, sleeve and hem length; too-tight sizes cling with strain wrinkles and ride up, loose sizes fold and sway; fit map colours; compare two sizes side by side; the recommended size is pre-chosen) | Done |
| 27 | Launch hardening (uploads checked by their first bytes and picture size; files on disk or a private Cloudflare R2 bucket with CDN headers for public files; Redis cache for size checks and shared rate limits; Download my data; daily clean-up; an automatic test proving shoppers' photos are never stored; JSON request logs; email jobs with retries and dead letters; admin Operations, Realism QA checklist and Analytics; k6 load test of 200 AI try-ons at once; secret and dependency scans; GitHub Actions test → build → deploy to staging and production) | Done |
| 28 | Joint-following live try-on (cloth lies along the thighs and hangs from the knees, so it rides up when walking and drapes over the lap when sitting; each shopper's thigh length learned while standing; new One Euro smoothing with bad-frame hold: no lag, a third less jitter; cloth keeps its width; motion benchmark of six everyday motions with pass/fail limits) | Done |
