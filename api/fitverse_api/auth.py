"""Accounts: sign up, sign in, sign out, profile and account deletion.

Sessions are signed tokens in an httpOnly, SameSite=Lax cookie. Every token carries the
user's token_version, so bumping it signs the user out on every device.
"""

from functools import wraps

from flask import Blueprint, current_app, g, jsonify, make_response, request
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from werkzeug.security import check_password_hash, generate_password_hash

from .db import SessionLocal, utcnow
from .errors import ApiError
from .extensions import limiter
from .i18n import clean, reset_email, tr
from .models import User
from .schemas import DeleteAccountIn, ForgotIn, LoginIn, ProfileUpdateIn, ResetIn, SignupIn

bp = Blueprint("auth", __name__)

# Checked when the email is unknown, so a wrong email takes as long as a wrong password.
_DUMMY_HASH = generate_password_hash("not-a-real-password-0")


def _serializer() -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt="fv-session")


def _set_session(resp, user: User):
    token = _serializer().dumps({"uid": user.id, "v": user.token_version})
    cfg = current_app.config
    resp.set_cookie(
        cfg["SESSION_COOKIE_NAME"], token, max_age=cfg["SESSION_MAX_AGE_SECONDS"],
        httponly=True, samesite="Lax", secure=cfg["COOKIE_SECURE"], path="/",
    )
    return resp


def _clear_session(resp):
    resp.delete_cookie(current_app.config["SESSION_COOKIE_NAME"], path="/", samesite="Lax")
    return resp


def current_user() -> User | None:
    token = request.cookies.get(current_app.config["SESSION_COOKIE_NAME"])
    if not token:
        return None
    try:
        data = _serializer().loads(token, max_age=current_app.config["SESSION_MAX_AGE_SECONDS"])
    except (BadSignature, SignatureExpired):
        return None
    user = SessionLocal.get(User, data.get("uid"))
    if user is None or user.token_version != data.get("v"):
        return None
    return user


def login_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        user = current_user()
        if user is None:
            raise ApiError(401, "not_signed_in", "Please sign in to continue.")
        g.user = user
        return fn(*args, **kwargs)
    return wrapper


def _json() -> dict:
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError(400, "bad_request", "Expected a JSON body.")
    return data


def _auth_limit():
    return current_app.config["AUTH_RATE_LIMIT"]


@bp.post("/auth/signup")
@limiter.limit(_auth_limit)
def signup():
    body = SignupIn.model_validate(_json())
    user = User(
        email=body.email, name=body.name,
        password_hash=generate_password_hash(body.password),
        privacy_accepted_at=utcnow(), language=body.language,
    )
    SessionLocal.add(user)
    try:
        SessionLocal.commit()
    except IntegrityError:
        SessionLocal.rollback()
        raise ApiError(409, "email_taken", "An account with this email already exists.",
                       {"email": "This email is already registered. Try signing in."})
    return _set_session(make_response(jsonify({"user": user.to_public()}), 201), user)


@bp.post("/auth/login")
@limiter.limit(_auth_limit)
def login():
    body = LoginIn.model_validate(_json())
    user = SessionLocal.scalar(select(User).where(User.email == body.email))
    ok = check_password_hash(user.password_hash if user else _DUMMY_HASH, body.password)
    if not user or not ok:
        raise ApiError(401, "wrong_credentials", "Email or password is incorrect.")
    return _set_session(make_response(jsonify({"user": user.to_public()})), user)


@bp.post("/auth/logout")
def logout():
    return _clear_session(make_response("", 204))


@bp.post("/auth/logout-all")
@login_required
def logout_all():
    g.user.token_version += 1
    SessionLocal.commit()
    return _clear_session(make_response("", 204))


# ------------------------------------------------------------------ forgot password
# The link carries a signed token: the user, and a fingerprint of their current password hash.
# Setting a new password changes the hash, so a link works once; it also expires after 30 min.
RESET_SECONDS = 30 * 60


def _reset_serializer() -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt="fv-reset")


def _pw_fingerprint(user: User) -> str:
    import hashlib
    return hashlib.sha256(user.password_hash.encode()).hexdigest()[:16]


def _forgot_key():
    body = request.get_json(silent=True) or {}
    return f"forgot:{str(body.get('email', '')).strip().lower()}"


def send_reset_email(user: User) -> None:
    """The one-time, 30-minute reset link (also sent by FitVerse support from the admin console)."""
    from . import mailer
    token = _reset_serializer().dumps({"uid": user.id, "fp": _pw_fingerprint(user)})
    link = f"{current_app.config['WEB_ORIGIN'].rstrip('/')}/reset-password?token={token}"
    first = user.name.split(" ")[0]
    # the account's own language (not the browser asking), English until they choose one
    subject, text = reset_email(clean(user.language))
    mailer.send(user.email, subject, text.format(first=first, link=link), sensitive=True)   # a secret link: never queued


@bp.post("/auth/forgot")
@limiter.limit("5 per hour", key_func=_forgot_key)     # per email: no flooding someone's inbox
@limiter.limit(_auth_limit)
def forgot():
    """Always the same answer, so it can't be used to find out who has an account."""
    body = ForgotIn.model_validate(_json())
    user = SessionLocal.scalar(select(User).where(User.email == body.email))
    if user:
        send_reset_email(user)
    return jsonify({"ok": True, "message": tr("If that email has a FitVerse account, we've sent a link to reset the password.")})


@bp.post("/auth/reset")
@limiter.limit(_auth_limit)
def reset():
    body = ResetIn.model_validate(_json())
    try:
        data = _reset_serializer().loads(body.token, max_age=RESET_SECONDS)
    except SignatureExpired:
        raise ApiError(400, "link_expired", "This link has expired. Ask for a new one.")
    except BadSignature:
        raise ApiError(400, "link_invalid", "This link isn't valid. Ask for a new one.")
    user = SessionLocal.get(User, data.get("uid"))
    if user is None or data.get("fp") != _pw_fingerprint(user):
        raise ApiError(400, "link_used", "This link has already been used. Ask for a new one.")
    user.password_hash = generate_password_hash(body.password)
    user.token_version += 1                          # signs out every device
    SessionLocal.commit()
    return _set_session(make_response(jsonify({"user": user.to_public()})), user)


@bp.get("/auth/session")
def session():
    """Who is signed in, if anyone. Always 200, so a signed-out visit isn't an error."""
    user = current_user()
    return jsonify({"user": user.to_public() if user else None})


@bp.get("/me")
@login_required
def me():
    return jsonify({"user": g.user.to_public()})


@bp.patch("/me")
@login_required
def update_me():
    body = ProfileUpdateIn.model_validate(_json())
    if body.name is not None:
        g.user.name = body.name
    if body.language is not None:
        g.user.language = body.language
    SessionLocal.commit()
    return jsonify({"user": g.user.to_public()})


@bp.delete("/me")
@login_required
@limiter.limit(_auth_limit)
def delete_me():
    body = DeleteAccountIn.model_validate(_json())
    if not check_password_hash(g.user.password_hash, body.password):
        raise ApiError(403, "wrong_password", "That password doesn't match.", {"password": "Wrong password."})
    # A brand owner's Razorpay subscription is stopped first, so a deleted account is never charged.
    from . import billing
    from . import razorpay as rzp
    try:
        billing.cancel_for_deleted_account(g.user.id)
    except rzp.RazorpayError:
        raise ApiError(503, "billing_busy", "We couldn't stop your shop's subscription at Razorpay just now, so nothing was deleted. Try again in a minute.")
    # Deleting the user row wipes everything: later tables cascade from users.id. Picture files
    # (wardrobe cut-outs, saved look photos, design pictures) aren't rows, so they are removed here.
    from .designs import media_files_for as design_files
    from .looks import media_files_for
    from .models import WardrobeItem
    from .storage import WARDROBE
    files = media_files_for(g.user.id) + design_files(g.user.id) + [(WARDROBE, p) for p in SessionLocal.scalars(
        select(WardrobeItem.image).where(WardrobeItem.user_id == g.user.id)) if p]
    SessionLocal.delete(g.user)
    SessionLocal.commit()
    for store, name in files:
        store.delete(name)
    return _clear_session(make_response("", 204))
