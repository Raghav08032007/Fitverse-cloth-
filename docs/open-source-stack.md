# FitVerse open-source stack: what we use, what we could add, what to avoid

Checked 2026-12-01 against each repo's LICENSE (GitHub API) and each model card (Hugging Face API).
A model counts as usable only if **both the code and the weights** allow commercial use.

## In use now
| Repo | License (code / weights) | What it does in FitVerse | Status |
|---|---|---|---|
| google-ai-edge/mediapipe | Apache-2.0 / Apache-2.0 | Pose, face and iris (height, Frame Fit), hand landmarks (watch, ring, bangles), selfie segmentation (hands and hair in front), live tracking | Running |
| danielgatis/rembg | MIT | Background removal engine | Running |
| u2net (via rembg) | Apache-2.0 | Fast garment cut-out (0.5 s): Trial Room uploads | Running |
| ZhengPeng7/BiRefNet (via rembg, lite) | MIT / MIT | Best garment cut-out (IoU 99.8% vs 98.4%): shop products and Lens | **Added today** |
| xuebinqin/DIS (IS-Net, via rembg) | Apache-2.0 / weights trained on DIS5K (check its terms before launch) | Jewellery cut-outs: keeps thin chains at 1.6 GB RAM (BiRefNet needs 11.6 GB on CPU) | **Added in Phase 5** |
| franciszzj/Leffa | MIT / MIT | Photo-realistic try-on on the GPU (second engine) | Installed (C:\fitverse-ai, port 5200) |
| **fashn-AI/fashn-vton-1.5** | Apache-2.0 / Apache-2.0 | Photo-realistic try-on, mask-free; keeps the garment's colour and the whole photo (main engine) | **Installed** (port 5201) |
| DWPose (fashn-ai/DWPose ONNX) | Apache-2.0 | Body pose for FASHN | **Installed** |
| GoGoDuck912/Self-Correction-Human-Parsing (SCHP, ATR model) | MIT | Human parsing for FASHN, replacing its NVIDIA non-commercial parser. FitVerse's drop-in package is in `C:\fitverse-ai\schp_parser` | **Installed** |
| patrickjohncyh/fashion-clip (official ONNX export) | MIT / MIT | My Wardrobe auto-tags: garment type, colour name, pattern, style (zero-shot, CPU) | **Added in Phase 4** |
| facebook/sam2.1-hiera-tiny (ONNX export: onnx-community/sam2.1-hiera-tiny-ONNX) | Apache-2.0 / Apache-2.0 | Arm outline in the Trial Room's photo mode: where each arm is, so a new top's body panel stops covering an arm beside the body (CPU, once per photo) | **Added in the Realistic by default phase** |
| advimman/lama (big-lama weights; TorchScript export from enesmsahin/simple-lama-inpainting) | Apache-2.0 / Apache-2.0 | Old clothes away in the Trial Room's photo mode: fills in where the shopper's own clothes peeked out around the new garment (on the try-on engine's GPU, ~3 s) | **Added in the Old clothes away phase** |
| **naver/anny** | Apache-2.0 / CC0 (MakeHuman assets) | 3D body shaped to your measurements; truth bodies for testing the 360° scan. Default topology only (its SMPL-X topology is non-commercial) | **Installed** (C:\fitverse-ai\venv-anny, port 5202) |
| huggingface/tokenizers | Apache-2.0 | Text tokens for FashionCLIP's label phrases | **Added in Phase 4** |
| MediaPipe selfie multiclass segmenter (server copy) | Apache-2.0 | Privacy: finds skin and hair in wardrobe photos, so photos of people keep tags only | **Added in Phase 4** |
| MediaPipe Face Landmarker + selfie multiclass segmenter (in the browser) | Apache-2.0 | Makeup (lips, eyes, blush, bindi) and hair colour; the segmenter runs in a Web Worker. Chosen over MediaPipe's hair segmenter, which took headscarves and dupattas for hair (3/3) | **Added in Phase 6** |
| Monk Skin Tone scale (Ellis Monk, Google) | CC BY 4.0 (credit required: shown on the Style page) | The 10-step skin tone scale for Colours That Suit You | **Added in Phase 6** |
| pallets/flask, sqlalchemy, pydantic, flask-limiter, flask-cors | BSD/MIT | API | Running |
| react, three.js, react-three-fiber, motion, tailwindcss, qrcode | MIT | Web app, 3D, animation, QR tags | Running |
| microsoft/playwright | Apache-2.0 | Browser tests | Running |

**Phase 7 (Design Studio) added no new packages.** The drawing, drag handles, procedural prints and 3D view use what was already installed (Canvas 2D, SVG, three.js).

| Proposed in Phase 7 | License | Would add | Status |
|---|---|---|---|
| freesewing/freesewing (`@freesewing/core`) | MIT | Full-size A4 paper pattern from the design and your measurements | **Not selected** (you chose not to add it in Phase 8) |
| konvajs/konva + react-konva | MIT | Canvas editor | Not needed: the editor uses SVG handles. Can add if wanted |

**Phase 8 (Tailor & Maker Network) added what you approved, and nothing else:**

| Added in Phase 8 | License | Used for | Notes |
|---|---|---|---|
| Leaflet 1.9.4 (`leaflet`, plus `@types/leaflet` for development) | BSD-2-Clause | Tailor maps and the shop pin | Used directly. **react-leaflet was not used**: its Hippocratic licence adds conditions beyond a standard open-source licence |
| All India Pincode Directory (data.gov.in) | Government Open Data License – India (GODL) | Pincode → area and map position for "search by pincode" | Commercial use allowed. **Credit is required**: "Source: data.gov.in, Department of Posts". The importer (`api/import_pincodes.py`) is ready; the data is not loaded until you add a free data.gov.in API key |
| OpenStreetMap map tiles (`tile.openstreetmap.org`) | Data ODbL; tile use under the OSMF tile policy | Map background, **in development only** | The OSMF tile servers aren't for production apps. Phase 10 added the switch: set `VITE_TILE_URL` and `VITE_TILE_ATTRIBUTION` (e.g. MapTiler on a commercial plan). The "© OpenStreetMap contributors" credit is kept |
| vite-plugin-pwa + workbox-window (vite-pwa/vite-plugin-pwa, GoogleChrome/workbox) | MIT | Installable app: manifest, service worker, offline My Measurements, cached camera models | Phase 9 |
| authlib/authlib | BSD-3-Clause | Fit ID: OAuth 2.0 authorization code + PKCE, refresh rotation, token revocation (RFC 6749 / 7636 / 7009) | Phase 9 |
| Shopify/cli (`@shopify/cli`) | MIT | Builds and checks the Shopify theme app extension (Theme Check, 0 offences). A developer tool: nothing from it ships in the extension | Phase 9 |
| FitVerse WooCommerce plugin (our code) | GPL-2.0-or-later | Required for WordPress plugins; it is a separate download, and FitVerse's own code stays proprietary. It talks to FitVerse only over HTTP | Phase 9 |
| php:8.3-cli Docker image | PHP License | Test only: runs the WooCommerce plugin's 46 checks against the dev site. Not shipped | Phase 9 |
| gunicorn (benoitc/gunicorn) | MIT | Production web server for the API (1 process, threads) | Phase 10 |
| sentry-sdk (getsentry/sentry-python) | MIT | Optional error alerts; scrubbed of personal data before sending | Phase 10 |
| pip-audit (pypa/pip-audit) | Apache-2.0 | Development tool: checks the pinned packages for known vulnerabilities. Not shipped | Phase 10 |
| python:3.11-slim and mysql:8.4 Docker images | PSF / GPL-2.0 (MySQL client tools, run as separate programs) | The API's base image; `mysqldump` for backups (run from the official image, not linked into FitVerse) | Phase 10 |
| Capacitor (ionic-team/capacitor) | MIT | Approved for an Android wrap of the installable app; not added yet (needs Android Studio) | Later |

## Worth adding next (commercial-safe, verified)
| Repo | License (code / weights) | What it would improve | Effort |
|---|---|---|---|
| Tau-J/rtmlib (RTMW / DWPose) | Apache-2.0 / Apache-2.0 | 133 whole-body keypoints (more precise feet and hands): better height scale, inseam and hand occlusion | Medium |
| DepthAnything/Depth-Anything-V2 **Small** | Apache-2.0 / Apache-2.0 | Body depth from the front photo alone, so a better circumference estimate when there is no side photo. (Base and Large weights are CC BY-NC: avoid) | Medium |
| facebookresearch/sam2 | Apache-2.0 / Apache-2.0 | Precise body and garment outlines when the shopper taps to correct | Medium |
| SCHP for Body Scan too | MIT (ATR-trained weights: check the ATR dataset terms before launch) | Separate hair from head height, sleeves from arms | Small: already installed |
| mlfoundations/open_clip | MIT | Similar-item search across shops | Later |
| IDEA-Research/GroundingDINO | Apache-2.0 | Find the garment in busy Lens product photos (model wearing it) | Phase 4 |
| Dolorousrtur/HOOD, ContourCraft | MIT | Research 3D cloth physics; built on SMPL (non-commercial). Could be ported to Anny | Later |

## Avoid for a business (non-commercial or no licence)
| Repo | Why |
|---|---|
| yisol/IDM-VTON, levihsu/OOTDiffusion, BoyuanJiang/FitDiT, Zheng-Chong/CatVTON, vivoCameraResearch/Magic-TryOn, shadow2496/VITON-HD | CC BY-NC(-SA) code and/or weights |
| nftblackmagic/catvton-flux, OmniTry | MIT/Apache code, but FLUX.1-dev / FLUX-Fill weights are non-commercial |
| rlawjdghek/StableVITON, CatV2TON | No licence file means no permission |
| rizavelioglu/tryoffdiff | SSPL |
| facebookresearch/sapiens, Depth-Anything-V2 Base/Large | CC BY-NC weights |
| SMPL / SMPL-X based (4D-Humans weights, SMPLer-X, SMPL-Anthropometry) | The SMPL body model needs a paid commercial licence |
| fashn-ai/fashn-human-parser | NVIDIA SegFormer licence: non-commercial |

## Measured so far
| Component | Measured |
|---|---|
| Body measurements (synthetic, noisy) | 0.6–1.5 cm mean error per measurement; inseam 2.2 cm (weakest) |
| Garment cut-out, u2net vs BiRefNet-lite | IoU 98.4% → 99.8%; 0.5 s → 7.4 s on CPU |
| Leffa try-on | 100–126 s per photo on an RTX 3050; face/background preserved at 31–42 dB |
