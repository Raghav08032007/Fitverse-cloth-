# Phase 3 · Realistic Try-On & FitVerse Lens: report

Date: 2026-11-30

## Features, end to end
| Feature | What works |
|---|---|
| **Realistic Try-On** | Leffa (MIT) on the laptop's RTX 3050, as a local service on `127.0.0.1:5200`. In the Trial Room, "Make it photo-realistic (AI)" sends the plain camera frame or photo with the chosen cloth and returns a photo-realistic picture to save |
| **Try-on queue** | One job on the GPU at a time, first come first served. The shopper sees their place in the queue, a live progress bar driven by Leffa's own denoising steps, and time left, and can keep using the Trial Room meanwhile. Each job belongs to the shopper who started it |
| **Fast / Best quality** | Fast uses 16 steps (about 1½ min); Best quality uses 30 steps (about 2 min) |
| **FitVerse Lens: paste a link** | Paste any product page or image link from any store into the Trial Room. FitVerse finds the product photo (as link previews do), cuts the garment out and adds it to your clothes |
| **FitVerse Lens: Chrome extension** | Right-click a product image → "Try on in FitVerse" (or right-click a page). Manifest V3 with only `contextMenus` and `storage` permissions; it can't read pages. Download it from `/lens` |
| **Safety** | Lens blocks SSRF: http(s) only on ports 80/443; every address must be public (no localhost, private, link-local or cloud-metadata ranges); redirects are re-checked per hop; size and time limits. Photos for AI try-on stay in memory, and results expire after 10 minutes in the GPU service |

## Test results
| Suite | Result |
|---|---|
| API (pytest) | 134 passed, including 25 for Lens (bad and private links, redirect into a private network, oversized files, product-image finding) and try-on job ownership |
| Browser, Phase 3 | 5 / 5 passed: queue → progress → finished photo; sign-in required; private links refused (pasted and from the extension); extension download and minimal permissions |

## Speed and quality (`api/eval_phase3.py`, real GPU runs)
Real GPU runs: RTX 3050 6 GB, 768×1024 output. Two public-domain photos × two garments.
Colour fidelity is ΔE between the garment photo's colour and the generated garment (lower is better; under ~10 looks the same).
Person preservation is PSNR of the head and floor areas, which must stay unchanged (above ~30 dB looks identical).

| Setting | Time per photo | Colour ΔE (colour photo) | Head / floor PSNR |
|---|---|---|---|
| 16 steps + reference acceleration | 62 s | 9.5 and **57.7** (once lost the colour completely) | 31–36 / 32–42 dB |
| **Fast: 16 steps** (now the default) | ~100 s | 13.5 and 24.6 | 31 / 32 dB |
| **Best quality: 30 steps** | ~126 s | **8.3** and 16.4 | 31–36 / 32–42 dB |

Findings acted on:
- **Reference acceleration is unreliable.** It once turned a green shirt brown, so it is switched off; Fast now just uses fewer steps.
- **Black-and-white photos give black-and-white clothes.** The model matches the photo's style, so a red dress came out black on an old monochrome portrait. Shoppers' phone photos are in colour; the monochrome test photos are excluded from the colour average.
- **GPU memory grew between jobs** (to 5.97 of 6 GB) until one job stalled for over 15 minutes. The service now frees cached memory after every job and runs without autograd; memory stays at 4.1 GB between jobs.
- **The person is preserved:** face and floor areas stay at 31–42 dB in every run, so only the clothing changes.

## FASHN VTON 1.5 vs Leffa (same photos and garments, RTX 3050)
FASHN runs with FitVerse's SCHP parser (MIT) in place of its NVIDIA non-commercial parser, so every
part that runs is Apache-2.0 or MIT. Times are uncontended single jobs.

| Engine | Time per photo | Colour ΔE (colour photo) | Head / floor PSNR |
|---|---|---|---|
| Leffa, 16 steps | ~100 s | 13.5 / 24.6 | 31 / 32 dB |
| Leffa, 30 steps | ~126 s | 8.3 / 16.4 | 31–36 / 32–42 dB |
| **FASHN, 20 steps (default)** | **~60 s** | **1.5 / 10.8** | **39–40 / 35–39 dB** |
| FASHN, 30 steps | ~95 s | 1.5 / 10.8 | 39–40 / 35–39 dB |

FASHN is faster, keeps the garment's true colour (ΔE 1.5 is invisible to the eye), and changes
less of the person's photo. 30 steps gave no visible gain over 20. **FASHN is now the default
engine** (`TRYON_URL=http://127.0.0.1:5201`); Leffa stays installed as a fallback. On
black-and-white photos FASHN also keeps more colour than Leffa (ΔE 15–33 vs 41–75).

## Limits
- **Single layer works best.** On a person wearing an open coat, the model recoloured the coat instead of replacing it. The Trial Room tells shoppers to use one fitted layer.
- **Speed.** A 6 GB laptop GPU takes minutes; a server GPU would take seconds.
- **Lens and DNS rebinding.** Lens checks the address before every request. Pinning the connection to the checked address would close the remaining DNS-rebinding gap; that's on the production list.
