import threading
from io import BytesIO

from flask import Flask, g, jsonify, request
from flask import Request as _Request
from sqlalchemy import text

from .config import Config
from .db import SessionLocal, init_engine
from .errors import ApiError, register_error_handlers
from .extensions import limiter

API_PREFIX = "/api/v1"
# Requests that run AI models on the CPU (cut-outs, body and face analysis, tagging).
HEAVY_ENDPOINTS = {
    "measurements.scan", "measurements.scan360", "measurements.garment_cutout", "measurements.accessory_cutout",
    "stores.product_photo", "lens.lens", "wardrobe.add_item", "looks.analyse", "looks.colours",
}


class InMemoryRequest(_Request):
    """Uploaded files stay in RAM. Werkzeug's default spools uploads over 500 KB to a
    temporary file on disk; photos of people must never touch the disk."""

    def _get_file_stream(self, total_content_length, content_type, filename=None, content_length=None):
        return BytesIO()

    def _load_form_data(self):
        # Every uploaded file is checked the first time a route reads request.files (so after its
        # sign-in check): first bytes must match the field's kind (uploads.py, Phase 27).
        super()._load_form_data()
        if not self.__dict__.get("_fv_files_checked"):
            self.__dict__["_fv_files_checked"] = True
            from .uploads import check_files
            check_files(self.__dict__.get("files"))


def create_app(config: type[Config] = Config) -> Flask:
    app = Flask(__name__)
    app.request_class = InMemoryRequest
    app.config["MAX_CONTENT_LENGTH"] = 20 * 1024 * 1024
    app.config.from_object(config)
    if not app.config["SECRET_KEY"] or not app.config["DATABASE_URL"]:
        raise RuntimeError("SECRET_KEY and DATABASE_URL must be set (see .env.example).")
    if app.config.get("PRODUCTION"):
        check_production(app.config)
    if app.config.get("PROXY_HOPS"):
        from werkzeug.middleware.proxy_fix import ProxyFix
        hops = app.config["PROXY_HOPS"]
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=hops, x_proto=hops, x_host=0)
    if app.config.get("SENTRY_DSN"):
        init_sentry(app.config["SENTRY_DSN"])

    app.extensions["engine"] = init_engine(app.config["DATABASE_URL"])
    # Rate limits: shared in Redis when there is one (several server processes then count together)
    storage = config.RATELIMIT_STORAGE_URI
    if storage == "memory://" and config.REDIS_URL:
        storage = config.REDIS_URL
    app.config["RATELIMIT_STORAGE_URI"] = storage
    # if Redis is unreachable, count in memory for a while rather than fail every request
    app.config["RATELIMIT_IN_MEMORY_FALLBACK_ENABLED"] = True
    app.config["RATELIMIT_SWALLOW_ERRORS"] = True
    limiter.init_app(app)
    register_error_handlers(app)

    @app.before_request
    def _require_json_for_writes():
        # Cross-site HTML forms can't send application/json, so this blocks form-based CSRF.
        # Photo uploads are multipart and must carry the X-FitVerse header, which a
        # cross-site form can't set either.
        # The OAuth token and revoke endpoints take form posts (RFC 6749) and use no cookies.
        if request.path in (f"{API_PREFIX}/oauth/token", f"{API_PREFIX}/oauth/revoke"):
            return
        if request.method in ("POST", "PATCH", "PUT", "DELETE") and request.path.startswith(API_PREFIX):
            if request.mimetype == "multipart/form-data":
                if request.headers.get("X-FitVerse") != "1":
                    raise ApiError(403, "forbidden", "Missing upload header.")
            elif request.content_length and not request.is_json:
                raise ApiError(415, "unsupported_media_type", "Send JSON with Content-Type: application/json.")

    # one JSON line per request in production: route pattern, status, ms, request id; no bodies (Phase 27)
    from . import logs
    logs.init(app)

    # every uploaded file: first bytes must match its field, pictures capped in pixels (Phase 27)
    from . import uploads
    uploads.init(app)                     # the per-file check itself runs in InMemoryRequest above

    # Photo jobs (AI models on the CPU): at most HEAVY_JOBS at once. Others wait up to HEAVY_WAIT
    # seconds for a turn, then get "busy, try again" instead of holding a server thread, so page
    # requests always find a free thread (Phase 10 load test: without this, 50 visitors uploading
    # photos pushed every page's p95 to 12 s).
    heavy = threading.BoundedSemaphore(int(app.config.get("HEAVY_JOBS", 2)))
    # running / waiting now, and how many were turned away: shown in the admin console
    jobs = app.extensions["photo_jobs"] = {"capacity": int(app.config.get("HEAVY_JOBS", 2)), "running": 0, "waiting": 0, "busy": 0}
    jobs_lock = threading.Lock()

    def _count(key, n):
        with jobs_lock:
            jobs[key] += n

    @app.before_request
    def _heavy_slot():
        if request.endpoint in HEAVY_ENDPOINTS:
            _count("waiting", 1)
            ok = heavy.acquire(timeout=float(app.config.get("HEAVY_WAIT", 20)))
            _count("waiting", -1)
            if not ok:
                _count("busy", 1)
                raise ApiError(503, "busy", "Lots of people are trying things on right now. Try again in a few seconds.",
                               retry_after=5)
            _count("running", 1)
            g.heavy_slot = True

    @app.teardown_request
    def _heavy_release(_exc=None):
        if g.pop("heavy_slot", False):
            _count("running", -1)
            heavy.release()

    @app.after_request
    def _security_headers(resp):
        h = resp.headers
        h.setdefault("X-Content-Type-Options", "nosniff")
        h.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        if request.path.startswith(API_PREFIX):
            h.setdefault("X-Frame-Options", "DENY")
            h.setdefault("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
            # nothing from the API may sit in a shared cache (a CDN in front of it, for example),
            # except files anyone may see that a handler marked so (storage.Store.serve(cdn=True))
            cc = h.get("Cache-Control", "")
            if g.get("cdn_cache") and resp.status_code == 200:
                n = int(g.cdn_cache)
                h["Cache-Control"] = f"public, max-age={n}, s-maxage={n}"
                h["CDN-Cache-Control"] = f"max-age={n}"
                return resp
            if "public" in cc:
                h["Cache-Control"] = cc.replace("public", "private")
            elif not cc:
                h["Cache-Control"] = "no-store"
            # fit text and messages depend on the shopper's language (i18n.py)
            resp.vary.update(("X-FitVerse-Lang", "Accept-Language"))
        if app.config.get("PRODUCTION"):
            h.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        return resp

    @app.get(f"{API_PREFIX}/features")
    def features():
        """Which optional features this server has, so the website hides the ones it doesn't."""
        return jsonify({"realisticTryOn": bool(app.config.get("TRYON_URL")), "body3d": bool(app.config.get("BODY3D_URL")),
                        "email": bool(app.config.get("SMTP_HOST"))})

    @app.get(f"{API_PREFIX}/health/ip")
    @limiter.limit("30 per minute")
    def health_ip():
        """Your own IP as the API sees it: after deploying, it must match your real IP (else fix PROXY_HOPS)."""
        return jsonify({"ip": request.remote_addr})

    @app.teardown_appcontext
    def _remove_session(_exc=None):
        SessionLocal.remove()

    @app.get(f"{API_PREFIX}/health")
    def health():
        try:
            SessionLocal.execute(text("SELECT 1"))
            db = "ok"
        except Exception:
            db = "down"
        return jsonify({"status": "ok" if db == "ok" else "degraded", "database": db}), 200 if db == "ok" else 503

    from .auth import bp as auth_bp
    from .measurements import bp as measurements_bp
    from .lens import bp as lens_bp
    from .stores import bp as stores_bp
    from .wardrobe import bp as wardrobe_bp
    from .looks import bp as looks_bp
    from .designs import bp as designs_bp
    from .tailors import bp as tailors_bp
    from .makers import bp as makers_bp
    from .bulk import bp as bulk_bp
    from .fitid import bp as fitid_bp, init_fitid
    from .sizereport import bp as sizereport_bp
    from .billing import bp as billing_bp
    from .admin import bp as admin_bp
    from .growth import bp as growth_bp
    from .results import bp as results_bp
    from .sizes import bp as sizes_bp
    from .brandcharts import bp as brandcharts_bp   # also adds its admin routes to the admin blueprint
    from .wording import bp as wording_bp           # also adds its admin routes to the admin blueprint
    app.register_blueprint(auth_bp, url_prefix=API_PREFIX)
    app.register_blueprint(measurements_bp, url_prefix=API_PREFIX)
    app.register_blueprint(stores_bp, url_prefix=API_PREFIX)
    app.register_blueprint(lens_bp, url_prefix=API_PREFIX)
    app.register_blueprint(wardrobe_bp, url_prefix=API_PREFIX)
    app.register_blueprint(looks_bp, url_prefix=API_PREFIX)
    app.register_blueprint(designs_bp, url_prefix=API_PREFIX)
    app.register_blueprint(tailors_bp, url_prefix=API_PREFIX)
    app.register_blueprint(makers_bp, url_prefix=API_PREFIX)
    app.register_blueprint(bulk_bp, url_prefix=API_PREFIX)
    app.register_blueprint(fitid_bp, url_prefix=API_PREFIX)
    app.register_blueprint(sizereport_bp, url_prefix=API_PREFIX)
    app.register_blueprint(billing_bp, url_prefix=API_PREFIX)
    app.register_blueprint(admin_bp, url_prefix=API_PREFIX)
    app.register_blueprint(growth_bp, url_prefix=API_PREFIX)
    app.register_blueprint(results_bp, url_prefix=API_PREFIX)
    app.register_blueprint(sizes_bp, url_prefix=API_PREFIX)
    app.register_blueprint(brandcharts_bp, url_prefix=API_PREFIX)
    app.register_blueprint(wording_bp, url_prefix=API_PREFIX)
    from .shopify import bp as shopify_bp
    app.register_blueprint(shopify_bp, url_prefix=API_PREFIX)
    from .shopfeed import bp as shopfeed_bp
    app.register_blueprint(shopfeed_bp, url_prefix=API_PREFIX)
    from .place import bp as place_bp
    app.register_blueprint(place_bp, url_prefix=API_PREFIX)
    from .privacy import bp as privacy_bp
    app.register_blueprint(privacy_bp, url_prefix=API_PREFIX)
    from .admin_ops import bp as admin_ops_bp
    app.register_blueprint(admin_ops_bp, url_prefix=API_PREFIX)
    init_fitid(app)
    return app


WEAK_SECRETS = {"dev", "change-me", "changeme", "secret", "fitverse"}


def check_production(cfg) -> None:
    """Refuse to start a production server with settings that would be unsafe."""
    problems = []
    key = cfg.get("SECRET_KEY", "")
    if len(key) < 32 or key.lower() in WEAK_SECRETS:
        problems.append("SECRET_KEY must be a random value of at least 32 characters (python -c \"import secrets; print(secrets.token_urlsafe(48))\").")
    if not str(cfg.get("WEB_ORIGIN", "")).startswith("https://"):
        problems.append("WEB_ORIGIN must be the site's https:// address.")
    if not cfg.get("COOKIE_SECURE"):
        problems.append("Cookies must be Secure in production.")
    if "127.0.0.1" in cfg.get("DATABASE_URL", "") or "localhost" in cfg.get("DATABASE_URL", ""):
        problems.append("DATABASE_URL points at this machine; use the managed database (Aiven).")
    # Phase 11: payments and GST invoices
    if bool(cfg.get("RAZORPAY_KEY_ID")) != bool(cfg.get("RAZORPAY_KEY_SECRET")):
        problems.append("Set both RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET, or neither (payments off).")
    if cfg.get("RAZORPAY_KEY_ID") and not cfg.get("RAZORPAY_WEBHOOK_SECRET"):
        problems.append("RAZORPAY_WEBHOOK_SECRET is needed with Razorpay keys, or no payment would ever be recorded.")
    if bool(cfg.get("SHOPIFY_API_KEY")) != bool(cfg.get("SHOPIFY_API_SECRET")):
        problems.append("Set both SHOPIFY_API_KEY and SHOPIFY_API_SECRET (the Shopify app's client id and secret), or neither.")
    if cfg.get("RAZORPAY_KEY_ID", "").startswith("rzp_test_"):
        problems.append("RAZORPAY_KEY_ID is a test key; use the live key in production.")
    if cfg.get("SELLER_GSTIN"):
        from .gst import check_gstin
        bad = check_gstin(cfg["SELLER_GSTIN"])
        if bad:
            problems.append(f"SELLER_GSTIN: {bad}")
        elif cfg["SELLER_GSTIN"][:2] != cfg.get("SELLER_STATE_CODE"):
            problems.append("SELLER_STATE_CODE must match the first two digits of SELLER_GSTIN.")
        if not cfg.get("SELLER_ADDRESS") or cfg.get("SELLER_LEGAL_NAME", "FitVerse") == "FitVerse":
            problems.append("With a GSTIN, set SELLER_LEGAL_NAME (the registered name) and SELLER_ADDRESS: both must be on a tax invoice.")
    if problems:
        raise RuntimeError("Not safe to start in production:\n- " + "\n- ".join(problems))


def init_sentry(dsn: str) -> None:
    """Error alerts. No personal data: no request bodies (measurements, photos), cookies, IPs or users."""
    import sentry_sdk
    from sentry_sdk.integrations.flask import FlaskIntegration

    def scrub(event, _hint):
        req = event.get("request") or {}
        req.pop("data", None)
        req.pop("cookies", None)
        if "headers" in req:
            req["headers"] = {k: v for k, v in req["headers"].items() if k.lower() not in ("cookie", "authorization", "x-forwarded-for")}
        if req.get("query_string"):
            req["query_string"] = "[removed]"
        event.pop("user", None)
        return event

    sentry_sdk.init(dsn=dsn, integrations=[FlaskIntegration()], send_default_pii=False, max_request_body_size="never",
                    traces_sample_rate=0.0, before_send=scrub)
