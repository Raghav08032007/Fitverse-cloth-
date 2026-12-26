import os
from pathlib import Path

from dotenv import load_dotenv

# The single .env lives at the repo root, shared by Docker and the API.
load_dotenv(Path(__file__).resolve().parents[2] / ".env")


class Config:
    SECRET_KEY = os.environ.get("SECRET_KEY", "")
    DATABASE_URL = os.environ.get("DATABASE_URL", "")
    SESSION_COOKIE_NAME = "fv_session"
    SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30  # 30 days
    PRODUCTION = os.environ.get("FLASK_ENV") == "production"
    COOKIE_SECURE = PRODUCTION
    RATELIMIT_STORAGE_URI = os.environ.get("RATELIMIT_STORAGE_URI", "memory://")
    # Phase 27: Redis (Render Key Value) for the cache and shared rate limits; unset = in memory
    REDIS_URL = os.environ.get("REDIS_URL", "")
    # Phase 27: one JSON line per request (on by default in production)
    LOG_JSON = os.environ.get("LOG_JSON", "1" if os.environ.get("FLASK_ENV") == "production" else "") == "1"
    # Phase 27: what one AI try-on costs on the GPU provider (₹), for the admin cost report
    GPU_COST_PER_TRYON_INR = float(os.environ.get("GPU_COST_PER_TRYON_INR", "4"))
    AUTH_RATE_LIMIT = os.environ.get("AUTH_RATE_LIMIT", "20 per minute")
    DEMO_RATE_LIMIT = os.environ.get("DEMO_RATE_LIMIT", "5 per hour")      # Book a demo, per address
    TESTING = False
    # Where the web app lives (the Fit ID consent screen and callback page).
    WEB_ORIGIN = os.environ.get("WEB_ORIGIN", "http://127.0.0.1:5180")
    # How many proxies sit in front of the API (Vercel rewrite + Render = 2). Rate limits are per
    # visitor IP, so this must be right: check GET /api/v1/health/ip after deploying.
    PROXY_HOPS = int(os.environ.get("PROXY_HOPS", "0"))
    SENTRY_DSN = os.environ.get("SENTRY_DSN", "")
    # Optional GPU services. Unset in production = the feature is hidden; in development they
    # default to the local services in C:/fitverse-ai.
    TRYON_URL = os.environ.get("TRYON_URL") or os.environ.get("LEFFA_URL") or ("" if PRODUCTION else "http://127.0.0.1:5200")
    # A cloud try-on service (ai-cloud/fashn_modal.py) wants this key on every call; the laptop
    # services don't. The engine sets the step count: FASHN 20, Leffa 16 (guessed from the port if unset).
    TRYON_TOKEN = os.environ.get("TRYON_TOKEN", "")
    TRYON_ENGINE = os.environ.get("TRYON_ENGINE", "")
    # Store pictures of a model wearing the garment: keep only the garment (measure/garment.py). 0 = off.
    GARMENT_FROM_MODEL = os.environ.get("GARMENT_FROM_MODEL", "1") != "0"
    BODY3D_URL = os.environ.get("BODY3D_URL") or ("" if PRODUCTION else "http://127.0.0.1:5202")
    # The sharpest garment cut-out (shop product photos, Lens). BiRefNet needs 7-12 GB of RAM on a CPU,
    # so production uses u2net unless a big enough server is set up (see measure/garment.py).
    CUTOUT_BEST = os.environ.get("CUTOUT_BEST") or ("u2net" if PRODUCTION else "birefnet-general-lite")
    # Photo jobs at once (one CPU core each with ORT_THREADS=1) and how long others wait for a turn.
    HEAVY_JOBS = int(os.environ.get("HEAVY_JOBS", "2"))
    HEAVY_WAIT = float(os.environ.get("HEAVY_WAIT", "20"))
    # Email (forgot password). Any SMTP provider; unset = links are logged in development only.
    SMTP_HOST = os.environ.get("SMTP_HOST", "")
    SMTP_PORT = int(os.environ.get("SMTP_PORT", "587"))
    SMTP_USER = os.environ.get("SMTP_USER", "")
    SMTP_PASSWORD = os.environ.get("SMTP_PASSWORD", "")
    MAIL_FROM = os.environ.get("MAIL_FROM", "FitVerse <no-reply@fitverse.in>")

    # Brand subscriptions (Phase 11). Razorpay keys from Dashboard -> Account & Settings -> API keys,
    # and the webhook secret you type when adding the webhook. Without keys, development uses a
    # built-in payment simulator; production then hides the "Pay" buttons.
    RAZORPAY_KEY_ID = os.environ.get("RAZORPAY_KEY_ID", "")
    RAZORPAY_KEY_SECRET = os.environ.get("RAZORPAY_KEY_SECRET", "")
    RAZORPAY_WEBHOOK_SECRET = os.environ.get("RAZORPAY_WEBHOOK_SECRET", "")
    RAZORPAY_API = os.environ.get("RAZORPAY_API", "https://api.razorpay.com/v1")
    TRIAL_DAYS = int(os.environ.get("TRIAL_DAYS", "14"))
    GRACE_DAYS = int(os.environ.get("GRACE_DAYS", "3"))            # paid features stay on while a payment retries
    # The seller on FitVerse's invoices. No GSTIN = not registered for GST: invoices carry no tax.
    SELLER_LEGAL_NAME = os.environ.get("SELLER_LEGAL_NAME", "FitVerse")
    SELLER_ADDRESS = os.environ.get("SELLER_ADDRESS", "")
    SELLER_GSTIN = os.environ.get("SELLER_GSTIN", "")
    SELLER_STATE_CODE = os.environ.get("SELLER_STATE_CODE", "33")    # 33 = Tamil Nadu
    GST_RATE = float(os.environ.get("GST_RATE", "18"))
    SAC_CODE = os.environ.get("SAC_CODE", "998315")                  # confirm with your CA
    # Phase 12: winning brands
    SALES_EMAIL = os.environ.get("SALES_EMAIL", "")                   # where "Book a demo" requests are emailed
    REFERRED_TRIAL_DAYS = int(os.environ.get("REFERRED_TRIAL_DAYS", "30"))
    REFERRAL_REWARD_DAYS = int(os.environ.get("REFERRAL_REWARD_DAYS", "30"))
    REFERRAL_REWARDS_PER_YEAR = int(os.environ.get("REFERRAL_REWARDS_PER_YEAR", "12"))
    # Phase 20: Shopify connection (orders, refunds, returns). Client id and secret of FitVerse's
    # Shopify app (Partner Dashboard -> Apps -> FitVerse -> Client credentials). Without them,
    # development uses a built-in pretend Shopify; production hides the "Connect Shopify" card.
    SHOPIFY_API_KEY = os.environ.get("SHOPIFY_API_KEY", "")
    SHOPIFY_API_SECRET = os.environ.get("SHOPIFY_API_SECRET", "")
    SHOPIFY_API_SECRET_OLD = os.environ.get("SHOPIFY_API_SECRET_OLD", "")     # while Shopify rotates the secret
    SHOPIFY_API_VERSION = os.environ.get("SHOPIFY_API_VERSION", "2026-10")


class TestConfig(Config):
    DATABASE_URL = os.environ.get("TEST_DATABASE_URL", "")
    TESTING = True
    REDIS_URL = ""                        # tests use the in-memory cache; test_hardening tries a real Redis on its own
    TRYON_TOKEN = ""                      # never the local .env key: tests that need one set it themselves
    AUTH_RATE_LIMIT = "1000 per minute"
