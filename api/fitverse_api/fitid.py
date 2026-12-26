"""Fit ID: a person's size profile, shared with a store only with their consent.

Standard OAuth 2.0 (Authlib, BSD-3): Authorization Code with PKCE (always required), refresh
tokens that rotate, and token revocation (RFC 7009). Scopes:

  size          the person's size for this brand's products (no body numbers)
  measurements  body measurements in cm
  profile       first name

Codes and tokens are stored only as SHA-256 hashes. Every read by a store is logged and shown
to the person ("Who saw my data"), and they can withdraw a store's access at any time, which
revokes all its tokens at once.

Stores that use only widget.js get the FitVerse callback page (/fitid/done) as a redirect URI:
it hands the code to the store page by postMessage, and only to the origins the brand
registered. Without the PKCE verifier, which never leaves the store page, the code is useless.
"""

import hashlib
import secrets
from datetime import timedelta
from urllib.parse import urlparse

from authlib.integrations.flask_oauth2 import AuthorizationServer, ResourceProtector, current_token
from authlib.oauth2.rfc6749 import ClientMixin, grants
from authlib.oauth2.rfc6749.errors import InvalidRequestError
from authlib.oauth2.rfc6750 import BearerTokenValidator
from authlib.oauth2.rfc7009 import RevocationEndpoint
from authlib.oauth2.rfc7636 import CodeChallenge
from flask import Blueprint, after_this_request, current_app, g, jsonify, request
from flask_cors import cross_origin
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select, update

from . import fit as fitlib
from . import fitlearn
from .auth import login_required
from .db import SessionLocal, utcnow
from .errors import ApiError
from .extensions import limiter
from .models import (Brand, BodyProfile, FitIdAccess, FitIdClient, FitIdCode, FitIdConsent, FitIdToken, Product, ProductSize,
                     User)

bp = Blueprint("fitid", __name__)

SCOPES = {
    "size": "Your size for their products (not your measurements)",
    "measurements": "Your body measurements (cm)",
    "profile": "Your first name",
}
ACCESS_SECONDS = 3600
REFRESH_DAYS = 90
CODE_SECONDS = 120
MEASURES = ("height", "chest", "waist", "hip", "shoulder", "sleeve", "inseam", "neck")
WEB_CALLBACK = "/fitid/done"


def _hash(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


def _scopes(s: str | None) -> list[str]:
    return [x for x in dict.fromkeys((s or "").split()) if x in SCOPES]


def _web_callback() -> str:
    return current_app.config["WEB_ORIGIN"].rstrip("/") + WEB_CALLBACK


# ------------------------------------------------------------------ Authlib glue

class Client(ClientMixin):
    """Wraps a FitIdClient row for Authlib."""

    def __init__(self, row: FitIdClient):
        self.row = row

    def get_client_id(self):
        return self.row.client_id

    def get_default_redirect_uri(self):
        return (self.row.redirect_uris or [_web_callback()])[0]

    def get_allowed_scope(self, scope):
        allowed = set(self.row.scopes.split())
        return " ".join(s for s in _scopes(scope) if s in allowed)

    def check_redirect_uri(self, redirect_uri):
        return redirect_uri in (self.row.redirect_uris or []) or (bool(self.row.origins) and redirect_uri == _web_callback())

    def check_client_secret(self, client_secret):
        return bool(self.row.secret_hash) and secrets.compare_digest(self.row.secret_hash, _hash(client_secret or ""))

    def check_endpoint_auth_method(self, method, endpoint):
        if self.row.secret_hash:
            return method in ("client_secret_basic", "client_secret_post")
        return method == "none"

    def check_response_type(self, response_type):
        return response_type == "code"

    def check_grant_type(self, grant_type):
        return grant_type in ("authorization_code", "refresh_token")


class Code:
    def __init__(self, row: FitIdCode):
        self.row = row
        self.code_challenge = row.code_challenge
        self.code_challenge_method = row.code_challenge_method

    def get_redirect_uri(self):
        return self.row.redirect_uri

    def get_scope(self):
        return self.row.scope

    def get_nonce(self):
        return None

    def get_auth_time(self):
        return None


class Token:
    def __init__(self, row: FitIdToken, client_row: FitIdClient):
        self.row, self.client_row = row, client_row

    def check_client(self, client):
        return client.row.id == self.row.client_id

    def get_scope(self):
        return self.row.scope

    def get_expires_in(self):
        return self.row.expires_in

    def is_expired(self):
        return utcnow() >= self.row.issued_at + timedelta(seconds=self.row.expires_in)

    def is_revoked(self):
        return self.row.revoked_at is not None

    def get_user(self):
        return SessionLocal.get(User, self.row.user_id)

    def get_client(self):
        return Client(self.client_row)


def _client_row(client_id: str) -> FitIdClient | None:
    row = SessionLocal.scalar(select(FitIdClient).where(FitIdClient.client_id == client_id))
    return row if row and not row.revoked_at else None


def query_client(client_id):
    row = _client_row(client_id)
    return Client(row) if row else None


def save_token(token: dict, req):
    user = req.user
    client = req.client
    SessionLocal.add(FitIdToken(client_id=client.row.id, user_id=user.id, access_hash=_hash(token["access_token"]),
                                refresh_hash=_hash(token["refresh_token"]) if token.get("refresh_token") else None,
                                scope=token.get("scope", ""), expires_in=token["expires_in"]))
    SessionLocal.commit()


class CodeGrant(grants.AuthorizationCodeGrant):
    TOKEN_ENDPOINT_AUTH_METHODS = ["client_secret_basic", "client_secret_post", "none"]

    def save_authorization_code(self, code, req):
        SessionLocal.add(FitIdCode(
            code_hash=_hash(code), client_id=req.client.row.id, user_id=req.user.id,
            redirect_uri=req.payload.redirect_uri or req.client.get_default_redirect_uri(), scope=req.payload.scope or "",
            code_challenge=req.payload.data.get("code_challenge"), code_challenge_method=req.payload.data.get("code_challenge_method") or "plain",
            expires_at=utcnow() + timedelta(seconds=CODE_SECONDS)))
        SessionLocal.commit()

    def query_authorization_code(self, code, client):
        row = SessionLocal.scalar(select(FitIdCode).where(FitIdCode.code_hash == _hash(code), FitIdCode.client_id == client.row.id))
        if row and row.expires_at > utcnow():
            return Code(row)
        return None

    def delete_authorization_code(self, authorization_code):
        SessionLocal.delete(authorization_code.row)
        SessionLocal.commit()

    def authenticate_user(self, authorization_code):
        u = SessionLocal.get(User, authorization_code.row.user_id)
        # the person may have withdrawn consent between the code and the exchange
        if not _consent(u.id, authorization_code.row.client_id):
            return None
        return u


class RequirePkce(CodeChallenge):
    """PKCE with S256 for every client, checked before the consent screen (Authlib alone only
    insists at the token step, and only for public clients)."""
    SUPPORTED_CODE_CHALLENGE_METHOD = ["S256"]

    def validate_code_challenge(self, grant, redirect_uri):
        data = grant.request.payload.data
        if not data.get("code_challenge") or data.get("code_challenge_method") != "S256":
            raise InvalidRequestError("Fit ID needs PKCE: send code_challenge with code_challenge_method=S256.")
        return super().validate_code_challenge(grant, redirect_uri)

    def validate_code_verifier(self, grant, result):
        if not grant.request.form.get("code_verifier"):
            raise InvalidRequestError("Missing 'code_verifier'")
        return super().validate_code_verifier(grant, result)


class RefreshGrant(grants.RefreshTokenGrant):
    TOKEN_ENDPOINT_AUTH_METHODS = ["client_secret_basic", "client_secret_post", "none"]
    INCLUDE_NEW_REFRESH_TOKEN = True    # rotate: each refresh token works once

    def authenticate_refresh_token(self, refresh_token):
        row = SessionLocal.scalar(select(FitIdToken).where(FitIdToken.refresh_hash == _hash(refresh_token)))
        if not row:
            return None
        if row.revoked_at is not None:
            # a refresh token used twice means it leaked: revoke everything for that person and store
            _revoke_all(row.user_id, row.client_id)
            SessionLocal.commit()
            return None
        if utcnow() > row.issued_at + timedelta(days=REFRESH_DAYS):
            return None
        return Token(row, SessionLocal.get(FitIdClient, row.client_id))

    def authenticate_user(self, refresh_token):
        if not _consent(refresh_token.row.user_id, refresh_token.row.client_id):
            return None
        return SessionLocal.get(User, refresh_token.row.user_id)

    def revoke_old_credential(self, refresh_token):
        refresh_token.row.revoked_at = utcnow()
        SessionLocal.commit()


class Revocation(RevocationEndpoint):
    CLIENT_AUTH_METHODS = ["client_secret_basic", "client_secret_post", "none"]

    def query_token(self, token_string, token_type_hint):
        h = _hash(token_string)
        row = SessionLocal.scalar(select(FitIdToken).where((FitIdToken.access_hash == h) | (FitIdToken.refresh_hash == h)))
        return Token(row, SessionLocal.get(FitIdClient, row.client_id)) if row else None

    def revoke_token(self, token, req):
        row = token.row
        row.revoked_at = utcnow()
        # the store disconnected: with no live tokens left, the shopper's yes ends too, so My Fit ID
        # shows the store as disconnected and connecting again asks again
        live = SessionLocal.scalar(select(FitIdToken.id).where(FitIdToken.user_id == row.user_id, FitIdToken.client_id == row.client_id,
                                                               FitIdToken.revoked_at.is_(None), FitIdToken.id != row.id,
                                                               FitIdToken.issued_at > utcnow() - timedelta(days=REFRESH_DAYS)).limit(1))
        if live is None:
            c = _consent(row.user_id, row.client_id)
            if c and c.revoked_at is None:
                c.revoked_at = utcnow()
        SessionLocal.commit()


class Validator(BearerTokenValidator):
    def authenticate_token(self, token_string):
        row = SessionLocal.scalar(select(FitIdToken).where(FitIdToken.access_hash == _hash(token_string)))
        if not row:
            return None
        c = SessionLocal.get(FitIdClient, row.client_id)
        if c is None or c.revoked_at:
            return None
        return Token(row, c)


require_token = ResourceProtector()
require_token.register_token_validator(Validator())


def init_fitid(app):
    app.config.setdefault("OAUTH2_REFRESH_TOKEN_GENERATOR", True)
    server = AuthorizationServer(app, query_client=query_client, save_token=save_token)
    server.register_token_generator("default", _generator(app))
    server.register_grant(CodeGrant, [RequirePkce(required=True)])
    server.register_grant(RefreshGrant)
    server.register_endpoint(Revocation)
    app.extensions["fitid"] = server


def _generator(app):
    from authlib.oauth2.rfc6750 import BearerTokenGenerator

    def tok(client=None, grant_type=None, user=None, scope=None):
        return "fvat_" + secrets.token_urlsafe(32)

    def ref(client=None, grant_type=None, user=None, scope=None):
        return "fvrt_" + secrets.token_urlsafe(40)

    return BearerTokenGenerator(tok, ref, lambda client, grant_type: ACCESS_SECONDS)


def _server() -> AuthorizationServer:
    return current_app.extensions["fitid"]


# ------------------------------------------------------------------ consent and access log

def _consent(user_id: int, client_pk: int) -> FitIdConsent | None:
    c = SessionLocal.scalar(select(FitIdConsent).where(FitIdConsent.user_id == user_id, FitIdConsent.client_id == client_pk))
    return c if c and not c.revoked_at else None


def _revoke_all(user_id: int, client_pk: int):
    now = utcnow()
    SessionLocal.execute(update(FitIdToken).where(FitIdToken.user_id == user_id, FitIdToken.client_id == client_pk,
                                                  FitIdToken.revoked_at.is_(None)).values(revoked_at=now))
    SessionLocal.execute(FitIdCode.__table__.delete().where(FitIdCode.user_id == user_id, FitIdCode.client_id == client_pk))


def _log(scope: str, detail: str | None = None):
    t = current_token.row
    client = SessionLocal.scalar(select(FitIdClient).where(FitIdClient.client_id == t.client_id))
    brand = client and SessionLocal.get(Brand, client.brand_id)
    if brand and brand.paused_at:
        raise ApiError(403, "brand_paused", "This shop's FitVerse account is paused.")
    SessionLocal.add(FitIdAccess(user_id=t.user_id, client_id=t.client_id, scope=scope, detail=(detail or "")[:120] or None))
    if brand:
        brand_id = brand.id

        @after_this_request
        def _count(resp):                         # each Fit ID read is a size check for the plan
            try:
                from .billing import note_size_check
                note_size_check(brand_id)
            except Exception:                     # never fail the shop's request over a usage email
                current_app.logger.warning("usage check failed", exc_info=True)
            return resp


def _authorize_info(user: User):
    """Check the request the store sent (client, redirect URI, scope, PKCE) without granting."""
    try:
        grant = _server().get_consent_grant(end_user=user)
    except Exception as e:  # authlib raises OAuth2Error subclasses with .error / .description
        raise ApiError(400, getattr(e, "error", "invalid_request"),
                       getattr(e, "description", None) or "This Fit ID request isn't valid. Go back to the store and try again.")
    row = grant.client.row
    scope = _scopes(grant.request.payload.scope) or ["size"]
    return grant, row, scope


# ------------------------------------------------------------------ the consent screen (FitVerse web app)

@bp.get("/oauth/authorize")
@login_required
def authorize_info():
    _, row, scope = _authorize_info(g.user)
    brand = SessionLocal.get(Brand, row.brand_id)
    have = _consent(g.user.id, row.id)
    granted = set((have.scope if have else "").split())
    has_profile = SessionLocal.scalar(select(BodyProfile.id).where(BodyProfile.user_id == g.user.id).limit(1)) is not None
    return jsonify({
        "client": {"name": row.name, "brand": brand.name, "city": brand.city,
                   "site": next((o for o in row.origins), None) or (urlparse(row.redirect_uris[0]).netloc if row.redirect_uris else None)},
        "scopes": [{"key": s, "label": SCOPES[s], "granted": s in granted} for s in scope],
        "alreadyAllowed": bool(have) and set(scope) <= granted,
        "hasMeasurements": has_profile,
    })


class DecisionIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    allow: bool


@bp.post("/oauth/authorize")
@login_required
@limiter.limit("60 per minute")
def authorize_decide():
    body = DecisionIn.model_validate(request.get_json(silent=True) or {})
    grant, row, scope = _authorize_info(g.user)
    if body.allow:
        c = SessionLocal.scalar(select(FitIdConsent).where(FitIdConsent.user_id == g.user.id, FitIdConsent.client_id == row.id))
        if c is None:
            c = FitIdConsent(user_id=g.user.id, client_id=row.id, scope=" ".join(scope))
            SessionLocal.add(c)
        else:
            old = [] if c.revoked_at else c.scope.split()
            c.scope = " ".join(dict.fromkeys(old + scope))
            c.revoked_at = None
            c.granted_at = utcnow()
        SessionLocal.commit()
    resp = _server().create_authorization_response(grant_user=g.user if body.allow else None, grant=grant)
    loc = resp.headers.get("Location")
    if not loc:
        raise ApiError(400, "invalid_request", "This Fit ID request isn't valid. Go back to the store and try again.")
    return jsonify({"redirect": loc})


@bp.get("/oauth/code-origins")
@limiter.limit("60 per minute")
def code_origins():
    """For the callback page: the store pages that may receive this code (doesn't use the code up)."""
    row = SessionLocal.scalar(select(FitIdCode).where(FitIdCode.code_hash == _hash(request.args.get("code", ""))))
    c = row and SessionLocal.get(FitIdClient, row.client_id)
    if not row or not c or c.revoked_at or row.expires_at <= utcnow():
        raise ApiError(404, "not_found", "That sign-in has expired. Go back to the store and try again.")
    return jsonify({"origins": c.origins, "store": SessionLocal.get(Brand, c.brand_id).name})


@bp.get("/oauth/clients/<client_id>/origins")
def client_origins(client_id: str):
    """For the FitVerse callback page: which store pages may receive the code."""
    row = _client_row(client_id)
    if not row:
        raise ApiError(404, "not_found", "Unknown Fit ID connection.")
    return jsonify({"origins": row.origins})


# ------------------------------------------------------------------ token endpoints (called by stores)

@bp.route("/oauth/token", methods=["POST", "OPTIONS"])
@cross_origin(origins="*", supports_credentials=False, methods=["POST"], allow_headers=["Content-Type", "Authorization"])
@limiter.limit("120 per minute")
def token():
    return _server().create_token_response()


@bp.route("/oauth/revoke", methods=["POST", "OPTIONS"])
@cross_origin(origins="*", supports_credentials=False, methods=["POST"], allow_headers=["Content-Type", "Authorization"])
@limiter.limit("120 per minute")
def revoke():
    return _server().create_endpoint_response(Revocation.ENDPOINT_NAME)


# ------------------------------------------------------------------ what stores can read

@bp.route("/fitid/me", methods=["GET", "OPTIONS"])
@cross_origin(origins="*", supports_credentials=False, methods=["GET"], allow_headers=["Authorization"])
@require_token()
def fitid_me():
    t = current_token.row
    scopes = t.scope.split()
    user = SessionLocal.get(User, t.user_id)
    # a stable ID per person *per store*: two stores can't match their customers through it
    pairwise = _hash(f"{t.client_id}:{t.user_id}:" + current_app.config["SECRET_KEY"])[:20]
    out = {"fitId": "fv_" + pairwise, "scopes": scopes}
    if "profile" in scopes:
        out["firstName"] = (user.name.split() or ["there"])[0]
        _log("profile")
    if "measurements" in scopes:
        prof = SessionLocal.scalar(select(BodyProfile).where(BodyProfile.user_id == t.user_id).order_by(BodyProfile.id.desc()).limit(1))
        out["measurements"] = ({k: getattr(prof, k) for k in MEASURES if getattr(prof, k) is not None} | {"measuredAt": prof.created_at.isoformat() + "Z"}) if prof else None
        _log("measurements")
    SessionLocal.commit()
    return jsonify(out)


@bp.route("/fitid/sizes", methods=["GET", "OPTIONS"])
@cross_origin(origins="*", supports_credentials=False, methods=["GET"], allow_headers=["Authorization"])
@require_token("size")
def fitid_sizes():
    """Sizes for up to 50 of this brand's products: ?sku=A&sku=B. Only the brand's own products."""
    t = current_token.row
    client = SessionLocal.get(FitIdClient, t.client_id)
    skus = list(dict.fromkeys(request.args.getlist("sku")))[:50]
    if not skus:
        raise ApiError(422, "invalid_input", "Ask for at least one sku.")
    prof = SessionLocal.scalar(select(BodyProfile).where(BodyProfile.user_id == t.user_id).order_by(BodyProfile.id.desc()).limit(1))
    if not prof:
        _log("size", "no measurements yet")
        SessionLocal.commit()
        return jsonify({"sizes": {}, "needsScan": True})
    body = {f: getattr(prof, f) for f in ("chest", "waist", "hip", "shoulder", "sleeve", "inseam") if getattr(prof, f)}
    products = SessionLocal.scalars(select(Product).where(Product.brand_id == client.brand_id, Product.sku.in_(skus), Product.active.is_(True))).all()
    sizes = {}
    by_product: dict[int, list] = {}
    for s in SessionLocal.scalars(select(ProductSize).where(ProductSize.product_id.in_([p.id for p in products]))):
        by_product.setdefault(s.product_id, []).append(s)
    for p in products:
        offsets = fitlearn.offsets_for(p)
        chart = [(s.label, fitlearn.apply(s.values(), offsets)) for s in sorted(by_product.get(p.id, []), key=lambda s: s.position)]
        best, _ = fitlib.recommend(body, chart, p.category, p.fit_style) if chart else (None, [])
        if best:
            sizes[p.sku] = {"size": best.label, "fit": best.verdict, "score": best.score, "summary": fitlib.summary(best)}
    _log("size", ", ".join(skus)[:120])
    SessionLocal.commit()
    return jsonify({"sizes": sizes, "needsScan": False})


# ------------------------------------------------------------------ the person's view: connected stores, who saw what

@bp.get("/me/fitid")
@login_required
def my_fitid():
    rows = SessionLocal.execute(select(FitIdConsent, FitIdClient, Brand).join(FitIdClient, FitIdClient.id == FitIdConsent.client_id)
                                .join(Brand, Brand.id == FitIdClient.brand_id).where(FitIdConsent.user_id == g.user.id)
                                .order_by(FitIdConsent.granted_at.desc())).all()
    log = SessionLocal.execute(select(FitIdAccess, FitIdClient, Brand).join(FitIdClient, FitIdClient.id == FitIdAccess.client_id)
                               .join(Brand, Brand.id == FitIdClient.brand_id).where(FitIdAccess.user_id == g.user.id)
                               .order_by(FitIdAccess.id.desc()).limit(100)).all()
    last = {}
    for a, c, _ in log:
        last.setdefault(c.id, a.at)
    return jsonify({
        "stores": [{"id": c.id, "brand": b.name, "app": c.name, "scopes": [{"key": s, "label": SCOPES[s]} for s in con.scope.split() if s in SCOPES],
                    "since": con.granted_at.isoformat() + "Z", "active": con.revoked_at is None,
                    "lastUsed": last[c.id].isoformat() + "Z" if c.id in last else None} for con, c, b in rows],
        "log": [{"brand": b.name, "scope": a.scope, "what": SCOPES.get(a.scope, a.scope), "detail": a.detail, "at": a.at.isoformat() + "Z"}
                for a, c, b in log],
    })


@bp.delete("/me/fitid/<int:cid>")
@login_required
def withdraw(cid: int):
    c = SessionLocal.scalar(select(FitIdConsent).where(FitIdConsent.user_id == g.user.id, FitIdConsent.client_id == cid))
    if not c:
        raise ApiError(404, "not_found", "That store isn't connected.")
    c.revoked_at = utcnow()
    _revoke_all(g.user.id, cid)
    SessionLocal.commit()
    return "", 204


# ------------------------------------------------------------------ Brand Hub: Fit ID connections

def _my_brand() -> Brand:
    b = SessionLocal.scalar(select(Brand).where(Brand.owner_id == g.user.id))
    if not b:
        raise ApiError(404, "no_brand", "Set up your brand first.")
    return b


def _valid_url(u: str, *, origin_only: bool) -> str:
    p = urlparse(u.strip())
    local = p.hostname in ("localhost", "127.0.0.1")
    if p.scheme not in ("https",) and not (local and p.scheme == "http"):
        raise ValueError("Use https:// (http:// only for localhost).")
    if not p.netloc or p.fragment or p.username or p.password:
        raise ValueError("That address isn't valid.")
    if origin_only:
        if p.path not in ("", "/") or p.query:
            raise ValueError("A site is just https://your-shop.com, without a path.")
        return f"{p.scheme}://{p.netloc}".lower()
    return u.strip()


class ClientIn(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)
    name: str = Field(min_length=2, max_length=80)
    kind: str = "public"                       # public (widget, Shopify storefront) | server (WooCommerce, your backend)
    origins: list[str] = Field(default_factory=list, max_length=10)
    redirectUris: list[str] = Field(default_factory=list, max_length=10)
    scopes: list[str] = Field(default_factory=lambda: ["size"])

    @field_validator("kind")
    @classmethod
    def _kind(cls, v):
        if v not in ("public", "server"):
            raise ValueError("public or server")
        return v

    @field_validator("origins")
    @classmethod
    def _origins(cls, v):
        return list(dict.fromkeys(_valid_url(x, origin_only=True) for x in v if x.strip()))

    @field_validator("redirectUris")
    @classmethod
    def _redirects(cls, v):
        return list(dict.fromkeys(_valid_url(x, origin_only=False) for x in v if x.strip()))

    @field_validator("scopes")
    @classmethod
    def _sc(cls, v):
        out = [s for s in dict.fromkeys(v) if s in SCOPES]
        if not out:
            raise ValueError("Pick at least one.")
        return out


def _client_out(c: FitIdClient) -> dict:
    return {"id": c.id, "clientId": c.client_id, "name": c.name, "kind": "server" if c.secret_hash else "public",
            "origins": c.origins, "redirectUris": c.redirect_uris, "scopes": c.scopes.split(),
            "createdAt": c.created_at.isoformat() + "Z", "revoked": c.revoked_at is not None,
            "people": SessionLocal.scalar(select(FitIdConsent.id).where(FitIdConsent.client_id == c.id, FitIdConsent.revoked_at.is_(None)).limit(1)) is not None}


@bp.get("/brand/fitid")
@login_required
def list_clients():
    b = _my_brand()
    rows = SessionLocal.scalars(select(FitIdClient).where(FitIdClient.brand_id == b.id).order_by(FitIdClient.id.desc())).all()
    from sqlalchemy import func
    counts = dict(SessionLocal.execute(select(FitIdConsent.client_id, func.count()).where(
        FitIdConsent.client_id.in_([r.id for r in rows]), FitIdConsent.revoked_at.is_(None)).group_by(FitIdConsent.client_id)).all()) if rows else {}
    return jsonify({"clients": [_client_out(r) | {"connected": counts.get(r.id, 0)} for r in rows],
                    "scopes": [{"key": k, "label": v} for k, v in SCOPES.items()], "callback": _web_callback()})


@bp.post("/brand/fitid")
@login_required
@limiter.limit("20 per hour")
def create_client():
    b = _my_brand()
    from .billing import require_feature
    require_feature(b, "fitid")                   # clients already made keep working after a downgrade
    body = ClientIn.model_validate(request.get_json(silent=True) or {})
    if not body.origins and not body.redirectUris:
        raise ApiError(422, "invalid_input", "Add your shop's site or a redirect address.", {"origins": "Add at least one."})
    if body.kind == "public" and not body.origins:
        raise ApiError(422, "invalid_input", "A widget connection needs your shop's site.", {"origins": "Add at least one."})
    secret = "fvcs_" + secrets.token_urlsafe(32) if body.kind == "server" else None
    c = FitIdClient(brand_id=b.id, client_id="fvc_" + secrets.token_hex(12), secret_hash=_hash(secret) if secret else None,
                    name=body.name, redirect_uris=body.redirectUris, origins=body.origins, scopes=" ".join(body.scopes))
    SessionLocal.add(c)
    SessionLocal.commit()
    return jsonify({"client": _client_out(c), "clientSecret": secret}), 201


@bp.delete("/brand/fitid/<int:cid>")
@login_required
def revoke_client(cid: int):
    b = _my_brand()
    c = SessionLocal.get(FitIdClient, cid)
    if not c or c.brand_id != b.id:
        raise ApiError(404, "not_found", "No such connection.")
    c.revoked_at = utcnow()
    SessionLocal.execute(update(FitIdToken).where(FitIdToken.client_id == c.id, FitIdToken.revoked_at.is_(None)).values(revoked_at=utcnow()))
    SessionLocal.commit()
    return "", 204

