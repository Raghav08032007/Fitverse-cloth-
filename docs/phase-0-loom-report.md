# Phase 0 · Loom (foundation): report

Date: 2026-11-29

## Features delivered, end to end
| Feature | What works |
|---|---|
| Doorway: sign up | Name, email, password with strength meter, privacy promise, server validation, duplicate email check, signed-in cookie |
| Doorway: sign in / out | Generic error message, rate limit, return to the page you were going to |
| Studio home | Greeting, profile progress ring, upcoming chapters |
| Keepsafe | Rename, sign out, sign out everywhere (invalidates every token), delete account with password + hold-to-confirm |
| Landing | 3D draggable mannequin with measuring rings, interactive fit map, roadmap rail, embed snippet copy, privacy section |
| Platform | MySQL in Docker, Alembic migrations, JSON-only writes (CSRF), httpOnly SameSite cookies, no request-body logging |

## Test results
| Suite | Result |
|---|---|
| API (pytest) | 51 / 51 passed |
| Browser (Playwright, desktop 1440 + mobile Pixel 7) | 47 passed, 1 skipped (mobile-only test on desktop), 0 failed |
| Production build | Passes; 3D chunk 296 KB gzip, lazy-loaded |

## Accuracy and precision (eval_phase0.py, test database)
Positive = "allowed in". 455 labelled samples.

| Task | Samples | TP | TN | FP | FN | Accuracy | Precision | Recall |
|---|---|---|---|---|---|---|---|---|
| Sign-up validation | 235 | 71 | 164 | 0 | 0 | 100.0% | 100.0% | 100.0% |
| Sign-in | 120 | 30 | 90 | 0 | 0 | 100.0% | 100.0% | 100.0% |
| Session guard | 100 | 20 | 80 | 0 | 0 | 100.0% | 100.0% | 100.0% |

These are rule-based checks, so 100% is the expected bar. Measurement accuracy (cm error against a tape) starts in Phase 1.

## Bugs the tests caught and fixed
1. After sign-up, the guest guard redirected before the welcome step, so the welcome message was lost.
2. After delete or sign-out, the old page's guard (still mounted during its exit animation) sent people to sign-in instead of home.
3. Toasts could show twice when an effect re-ran.
4. Fit-map sentences capitalised mid-sentence.
5. 243 px of sideways scroll on phones, caused by the code snippet.
6. A 401 console error on every signed-out visit; replaced by a `/auth/session` endpoint that always returns 200.
