"""Phase 8 · Tailor Connect: find a tailor near you, book an alteration or have a design stitched.

Privacy rules (tested in tests/test_tailors.py):
- Your measurements are copied into an order only if you agree when booking.
- The tailor sees them only while the order is open (accepted → ready), never while it's just
  a request, and they are wiped from the order when it closes (delivered, declined, cancelled).
- The tailor sees your first name only. You see the tailor's phone and full address once they
  accept your order; before that, only their area.
"""

from __future__ import annotations

import math
import re
import secrets
from datetime import datetime, timedelta

from flask import Blueprint, g, jsonify, request
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from sqlalchemy import func, select

from . import design_spec as ds
from .auth import login_required
from .db import SessionLocal, utcnow
from .designs import summary as design_summary
from .errors import ApiError
from .extensions import limiter
from .models import BodyProfile, Design, OrderEvent, OrderMessage, Pincode, Tailor, TailorOrder, User

bp = Blueprint("tailors", __name__)


def _per_user() -> str:
    """Rate-limit key for signed-in routes: the account, not the IP (many people share one mobile IP in India)."""
    return f"user:{g.user.id}"

SERVICES = {
    "alteration": "Alterations",
    "blouse": "Blouse stitching",
    "kurta": "Kurta stitching",
    "kurti": "Kurti stitching",
    "shirt": "Shirt stitching",
    "dress": "Dress stitching",
    "fall_pico": "Saree fall & pico",
}
STITCHABLE = ("blouse", "kurta", "kurti", "shirt", "dress")   # Design Studio templates
LANGUAGES = {"ta": "Tamil", "en": "English", "hi": "Hindi", "te": "Telugu", "kn": "Kannada", "ml": "Malayalam"}
STATUS_LABEL = {
    "requested": "Requested", "accepted": "Accepted", "declined": "Declined", "cutting": "Cutting & stitching",
    "trial": "Ready for trial", "ready": "Ready to collect", "delivered": "Delivered", "cancelled": "Cancelled",
}
SHARED = ("accepted", "cutting", "trial", "ready")             # the tailor sees measurements
CLOSED = ("delivered", "declined", "cancelled")
TAILOR_MOVES = {
    "requested": ("accepted", "declined"),
    "accepted": ("cutting", "ready"),
    "cutting": ("trial", "ready"),
    "trial": ("cutting", "ready"),
    "ready": ("delivered",),
}
CUSTOMER_MOVES = {"requested": ("cancelled",), "accepted": ("cancelled",)}
MAX_RADIUS_KM = 50.0
MAX_MESSAGES = 200


def _json() -> dict:
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError(400, "bad_request", "Expected a JSON body.")
    return data


def _invalid(e: ValidationError) -> ApiError:
    err = e.errors()[0]
    where = ".".join(str(x) for x in err["loc"])
    msg = str(err["msg"]).removeprefix("Value error, ")
    return ApiError(422, "invalid_input", f"{where}: {msg}" if where else msg)


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(a)))


def _first(u: User | None) -> str:
    return (u.name.split()[0] if u and u.name.strip() else "Customer")[:40]


# ------------------------------------------------------------------ tailor profile

class TailorIn(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)
    name: str = Field(min_length=2, max_length=80)
    about: str | None = Field(default=None, max_length=300)
    phone: str
    address: str = Field(min_length=5, max_length=200)
    area: str = Field(min_length=2, max_length=80)
    city: str = Field(min_length=2, max_length=60)
    pincode: str
    lat: float = Field(ge=6.0, le=37.5)        # India's bounding box
    lng: float = Field(ge=68.0, le=97.5)
    services: dict[str, int]
    turnaroundDays: int = Field(default=7, ge=1, le=60)
    homeVisit: bool = False
    womenRun: bool = False
    languages: list[str] = Field(default_factory=lambda: ["ta", "en"])
    accepting: bool = True

    @field_validator("phone")
    @classmethod
    def _phone(cls, v: str) -> str:
        digits = re.sub(r"[\s\-()]", "", v)
        if not re.fullmatch(r"(\+91)?[6-9]\d{9}", digits):
            raise ValueError("Give a 10-digit Indian mobile number.")
        return digits[-10:]

    @field_validator("pincode")
    @classmethod
    def _pin(cls, v: str) -> str:
        if not re.fullmatch(r"[1-9]\d{5}", v):
            raise ValueError("A pincode has 6 digits.")
        return v

    @field_validator("services")
    @classmethod
    def _services(cls, v: dict) -> dict:
        if not v:
            raise ValueError("Pick at least one service.")
        out = {}
        for k, price in v.items():
            if k not in SERVICES:
                raise ValueError(f"Unknown service {k}.")
            if not isinstance(price, int) or not 10 <= price <= 100000:
                raise ValueError(f"Give a starting price between ₹10 and ₹1,00,000 for {SERVICES[k]}.")
            out[k] = price
        return out

    @field_validator("languages")
    @classmethod
    def _langs(cls, v: list) -> list:
        v = [x for x in dict.fromkeys(v) if x in LANGUAGES]
        if not v:
            raise ValueError("Pick at least one language.")
        return v


def _slug(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:48] or "tailor"
    slug, n = base, 1
    while SessionLocal.scalar(select(Tailor.id).where(Tailor.slug == slug)):
        n += 1
        slug = f"{base}-{n}"
    return slug


def _ratings(ids: list[int]) -> dict[int, tuple[float, int]]:
    if not ids:
        return {}
    rows = SessionLocal.execute(
        select(TailorOrder.tailor_id, func.avg(TailorOrder.rating), func.count(TailorOrder.rating))
        .where(TailorOrder.tailor_id.in_(ids), TailorOrder.rating.is_not(None)).group_by(TailorOrder.tailor_id))
    return {tid: (round(float(avg), 1), int(n)) for tid, avg, n in rows}


def _tailor_out(t: Tailor, rating: tuple[float, int] | None = None, private: bool = False, distance: float | None = None) -> dict:
    out = {
        "slug": t.slug, "name": t.name, "about": t.about, "area": t.area, "city": t.city, "pincode": t.pincode,
        "lat": round(t.lat, 3), "lng": round(t.lng, 3),     # about 100 m: enough for the map, not the door
        "services": [{"key": k, "label": SERVICES[k], "fromInr": v} for k, v in t.services.items()],
        "turnaroundDays": t.turnaround_days, "homeVisit": t.home_visit, "womenRun": t.women_run,
        "languages": [{"code": c, "label": LANGUAGES[c]} for c in t.languages], "accepting": t.accepting,
        "rating": rating[0] if rating else None, "ratings": rating[1] if rating else 0,
    }
    if distance is not None:
        out["distanceKm"] = round(distance, 1)
    if private:
        out.update({"phone": t.phone, "address": t.address, "lat": t.lat, "lng": t.lng})
    return out


def _my_shop(required: bool = True) -> Tailor | None:
    t = SessionLocal.scalar(select(Tailor).where(Tailor.owner_id == g.user.id))
    if t is None and required:
        raise ApiError(404, "no_shop", "Set up your tailor shop first.")
    return t


@bp.get("/tailors/options")
def options():
    return jsonify({
        "services": [{"key": k, "label": v} for k, v in SERVICES.items()],
        "stitchable": list(STITCHABLE),
        "languages": [{"code": k, "label": v} for k, v in LANGUAGES.items()],
        "statuses": [{"key": k, "label": v} for k, v in STATUS_LABEL.items()],
    })


@bp.get("/pincodes/<pin>")
def pincode(pin: str):
    if not re.fullmatch(r"[1-9]\d{5}", pin):
        raise ApiError(422, "invalid_input", "A pincode has 6 digits.")
    p = SessionLocal.get(Pincode, pin)
    if p is None:
        raise ApiError(404, "unknown_pincode", "We don't know that pincode yet.")
    return jsonify({"pincode": p.pincode, "areas": p.areas, "district": p.district, "state": p.state,
                    "lat": p.lat, "lng": p.lng})


@bp.get("/tailor/me")
@login_required
def my_shop():
    t = _my_shop()
    return jsonify({"tailor": _tailor_out(t, _ratings([t.id]).get(t.id), private=True)})


@bp.post("/tailor/me")
@login_required
@limiter.limit("10 per hour", key_func=_per_user)
def create_shop():
    if _my_shop(required=False):
        raise ApiError(409, "exists", "You already have a tailor shop.")
    try:
        b = TailorIn.model_validate(_json())
    except ValidationError as e:
        raise _invalid(e)
    t = Tailor(owner_id=g.user.id, slug=_slug(b.name), name=b.name, about=b.about or None, phone=b.phone, address=b.address,
               area=b.area, city=b.city, pincode=b.pincode, lat=b.lat, lng=b.lng, services=b.services,
               turnaround_days=b.turnaroundDays, home_visit=b.homeVisit, women_run=b.womenRun, languages=b.languages,
               accepting=b.accepting)
    SessionLocal.add(t)
    SessionLocal.commit()
    return jsonify({"tailor": _tailor_out(t, None, private=True)}), 201


@bp.patch("/tailor/me")
@login_required
def update_shop():
    t = _my_shop()
    cur = {"name": t.name, "about": t.about, "phone": t.phone, "address": t.address, "area": t.area, "city": t.city,
           "pincode": t.pincode, "lat": t.lat, "lng": t.lng, "services": t.services, "turnaroundDays": t.turnaround_days,
           "homeVisit": t.home_visit, "womenRun": t.women_run, "languages": t.languages, "accepting": t.accepting}
    try:
        b = TailorIn.model_validate({**cur, **_json()})
    except ValidationError as e:
        raise _invalid(e)
    t.name, t.about, t.phone, t.address, t.area, t.city, t.pincode = b.name, b.about or None, b.phone, b.address, b.area, b.city, b.pincode
    t.lat, t.lng, t.services, t.turnaround_days = b.lat, b.lng, b.services, b.turnaroundDays
    t.home_visit, t.women_run, t.languages, t.accepting = b.homeVisit, b.womenRun, b.languages, b.accepting
    SessionLocal.commit()
    return jsonify({"tailor": _tailor_out(t, _ratings([t.id]).get(t.id), private=True)})


# ------------------------------------------------------------------ search

def _float(name: str) -> float | None:
    v = request.args.get(name)
    if v in (None, ""):
        return None
    try:
        return float(v)
    except ValueError:
        raise ApiError(422, "invalid_input", f"{name} must be a number.")


@bp.get("/tailors")
@limiter.limit("120 per minute")
def search():
    """Tailors near a point (lat/lng) or a pincode, nearest first. Filters: service, women, home."""
    lat, lng = _float("lat"), _float("lng")
    pin = (request.args.get("pincode") or "").strip()
    radius = min(_float("radius") or 10.0, MAX_RADIUS_KM)
    service = request.args.get("service") or None
    if service and service not in SERVICES:
        raise ApiError(422, "invalid_input", "Unknown service.")
    where = {"source": "location"}
    q = select(Tailor).where(Tailor.hidden_at.is_(None))       # hidden by moderation: not listed
    if request.args.get("women") == "1":
        q = q.where(Tailor.women_run.is_(True))
    if request.args.get("home") == "1":
        q = q.where(Tailor.home_visit.is_(True))

    if lat is None or lng is None:
        if not re.fullmatch(r"[1-9]\d{5}", pin):
            raise ApiError(422, "invalid_input", "Share your location or type a 6-digit pincode.")
        p = SessionLocal.get(Pincode, pin)
        if p is not None and p.lat is not None:
            lat, lng = p.lat, p.lng
            where = {"source": "pincode", "pincode": pin, "area": ", ".join(p.areas[:2]), "district": p.district}
        else:
            # we don't know where this pincode is: tailors who gave this pincode, without distances
            rows = [t for t in SessionLocal.scalars(q.where(Tailor.pincode == pin)) if not service or service in t.services]
            rat = _ratings([t.id for t in rows])
            rows.sort(key=lambda t: (not t.accepting, -(rat.get(t.id, (0, 0))[0])))
            return jsonify({"where": {"source": "pincode_only", "pincode": pin}, "radiusKm": None,
                            "tailors": [_tailor_out(t, rat.get(t.id)) for t in rows[:50]]})
    if not (6.0 <= lat <= 37.5 and 68.0 <= lng <= 97.5):
        raise ApiError(422, "invalid_input", "That location isn't in India.")

    # bounding box first (cheap, uses the table), exact distance after
    dlat = radius / 111.0
    dlng = radius / (111.0 * max(0.2, math.cos(math.radians(lat))))
    q = q.where(Tailor.lat.between(lat - dlat, lat + dlat), Tailor.lng.between(lng - dlng, lng + dlng))
    found = []
    for t in SessionLocal.scalars(q):
        if service and service not in t.services:
            continue
        d = haversine_km(lat, lng, t.lat, t.lng)
        if d <= radius:
            found.append((d, t))
    found.sort(key=lambda x: (not x[1].accepting, x[0]))
    rat = _ratings([t.id for _, t in found])
    return jsonify({"where": {**where, "lat": round(lat, 4), "lng": round(lng, 4)}, "radiusKm": radius,
                    "tailors": [_tailor_out(t, rat.get(t.id), distance=d) for d, t in found[:50]]})


@bp.get("/tailors/<slug>")
def profile(slug: str):
    t = SessionLocal.scalar(select(Tailor).where(Tailor.slug == slug))
    if t is None or t.hidden_at:
        raise ApiError(404, "not_found", "That tailor isn't on FitVerse.")
    reviews = SessionLocal.execute(
        select(TailorOrder.rating, TailorOrder.review, TailorOrder.rated_at, TailorOrder.service, User.name)
        .join(User, User.id == TailorOrder.customer_id)
        .where(TailorOrder.tailor_id == t.id, TailorOrder.rating.is_not(None))
        .order_by(TailorOrder.rated_at.desc()).limit(20)).all()
    return jsonify({"tailor": _tailor_out(t, _ratings([t.id]).get(t.id)), "reviews": [
        {"rating": r, "review": rv, "at": at.isoformat() + "Z", "service": SERVICES.get(s, s), "by": (n.split()[0] if n else "Customer")}
        for r, rv, at, s, n in reviews]})


# ------------------------------------------------------------------ orders

class BookIn(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)
    tailor: str
    service: str
    designId: int | None = None
    garment: str | None = Field(default=None, max_length=120)
    work: str | None = Field(default=None, max_length=300)
    notes: str | None = Field(default=None, max_length=500)
    handover: str = "drop_off"
    shareMeasurements: bool = False


def _code() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    while True:
        c = "FV-" + "".join(secrets.choice(alphabet) for _ in range(6))
        if not SessionLocal.scalar(select(TailorOrder.id).where(TailorOrder.code == c)):
            return c


def _latest_values(user_id: int) -> dict | None:
    prof = SessionLocal.scalar(select(BodyProfile).where(BodyProfile.user_id == user_id)
                               .order_by(BodyProfile.created_at.desc(), BodyProfile.id.desc()).limit(1))
    return prof.to_public()["values"] if prof else None


def _event(o: TailorOrder, status: str, by_tailor: bool, note: str | None = None):
    SessionLocal.add(OrderEvent(order_id=o.id, status=status, note=note, by_tailor=by_tailor))


@bp.post("/orders")
@login_required
@limiter.limit("30 per hour", key_func=_per_user)
def book():
    try:
        b = BookIn.model_validate(_json())
    except ValidationError as e:
        raise _invalid(e)
    t = SessionLocal.scalar(select(Tailor).where(Tailor.slug == b.tailor))
    if t is None or t.hidden_at:
        raise ApiError(404, "not_found", "That tailor isn't on FitVerse.")
    if t.owner_id == g.user.id:
        raise ApiError(409, "own_shop", "You can't book your own shop.")
    if not t.accepting:
        raise ApiError(409, "not_accepting", f"{t.name} isn't taking new orders right now.")
    if b.service not in t.services:
        raise ApiError(422, "invalid_input", f"{t.name} doesn't offer {SERVICES.get(b.service, b.service).lower()}.")
    if b.handover not in ("drop_off", "home_visit"):
        raise ApiError(422, "invalid_input", "Choose drop-off or a home visit.")
    if b.handover == "home_visit" and not t.home_visit:
        raise ApiError(422, "invalid_input", f"{t.name} doesn't do home visits.")

    kind = "alteration" if b.service in ("alteration", "fall_pico") else "stitching"
    design = None
    if kind == "stitching":
        if b.designId is None:
            if not b.garment:
                raise ApiError(422, "invalid_input", "Pick one of your designs, or describe the garment.", {"designId": "required"})
        else:
            design = SessionLocal.get(Design, b.designId)
            visible = design is not None and (design.user_id == g.user.id or (design.published_at and not design.hidden))
            if not visible:
                raise ApiError(404, "not_found", "That design doesn't exist.")
            if design.params.get("template") != b.service:
                raise ApiError(422, "invalid_input", f"That design is a {design.params.get('template')}; pick {SERVICES[b.service].lower()} for a different garment.")
        if not b.shareMeasurements:
            raise ApiError(422, "consent_needed", "To stitch for you, the tailor needs your measurements. Tick the box to share them for this order.")
    elif not b.work:
        raise ApiError(422, "invalid_input", "Say what needs doing, e.g. \"take in the waist by 2 cm\".", {"work": "required"})

    values = _latest_values(g.user.id) if b.shareMeasurements else None
    if kind == "stitching" and not values:
        raise ApiError(409, "no_measurements", "Add your measurements first (Body Scan or type them in).")

    o = TailorOrder(code=_code(), customer_id=g.user.id, tailor_id=t.id, kind=kind, service=b.service,
                    design_id=design.id if design else None, design_name=design.name if design else None,
                    design_params=dict(design.params) if design else None, garment=b.garment or None, work=b.work or None,
                    notes=b.notes or None, handover=b.handover, measurements=values, status="requested")
    SessionLocal.add(o)
    SessionLocal.flush()
    _event(o, "requested", by_tailor=False)
    SessionLocal.commit()
    return jsonify({"order": _order_out(o, t, as_tailor=False)}), 201


def _order_for(code: str) -> tuple[TailorOrder, Tailor, bool]:
    """The order, its tailor, and whether the signed-in user is the tailor (else the customer)."""
    o = SessionLocal.scalar(select(TailorOrder).where(TailorOrder.code == code))
    if o is None:
        raise ApiError(404, "not_found", "That order doesn't exist.")
    t = SessionLocal.get(Tailor, o.tailor_id)
    if o.customer_id == g.user.id:
        return o, t, False
    if t.owner_id == g.user.id:
        return o, t, True
    raise ApiError(404, "not_found", "That order doesn't exist.")


def _order_out(o: TailorOrder, t: Tailor, as_tailor: bool, full: bool = False) -> dict:
    out = {
        "code": o.code, "kind": o.kind, "service": o.service, "serviceLabel": SERVICES.get(o.service, o.service),
        "status": o.status, "statusLabel": STATUS_LABEL[o.status], "design": None,
        "garment": o.garment, "work": o.work, "notes": o.notes, "handover": o.handover,
        "quoteInr": o.quote_inr, "dueDate": o.due_date.date().isoformat() if o.due_date else None,
        "rating": o.rating, "review": o.review, "createdAt": o.created_at.isoformat() + "Z",
        "updatedAt": o.updated_at.isoformat() + "Z", "closed": o.status in CLOSED,
        "measurementsShared": o.measurements is not None or o.measurements_wiped_at is not None,
        "measurementsWiped": o.measurements_wiped_at is not None,
    }
    if o.design_params:
        out["design"] = {"id": o.design_id, "name": o.design_name, "params": o.design_params,
                         "summary": design_summary(o.design_params)}
    if as_tailor:
        out["customer"] = _first(SessionLocal.get(User, o.customer_id))
        out["moves"] = list(TAILOR_MOVES.get(o.status, ()))
        # measurements only while the order is open
        out["measurements"] = o.measurements if o.status in SHARED else None
    else:
        reveal = o.status in SHARED or o.status == "delivered"
        out["tailor"] = _tailor_out(t, None, private=reveal)
        out["moves"] = list(CUSTOMER_MOVES.get(o.status, ()))
        out["measurements"] = o.measurements
        out["canRate"] = o.status == "delivered" and o.rating is None
    if full:
        out["events"] = [{"status": e.status, "label": STATUS_LABEL[e.status], "note": e.note, "byTailor": e.by_tailor,
                          "at": e.created_at.isoformat() + "Z"}
                         for e in SessionLocal.scalars(select(OrderEvent).where(OrderEvent.order_id == o.id).order_by(OrderEvent.id))]
        out["messages"] = [{"id": m.id, "fromTailor": m.from_tailor, "mine": m.from_tailor == as_tailor, "body": m.body,
                            "at": m.created_at.isoformat() + "Z"}
                           for m in SessionLocal.scalars(select(OrderMessage).where(OrderMessage.order_id == o.id).order_by(OrderMessage.id))]
    return out


@bp.get("/orders")
@login_required
def my_orders():
    rows = SessionLocal.execute(select(TailorOrder, Tailor).join(Tailor, Tailor.id == TailorOrder.tailor_id)
                                .where(TailorOrder.customer_id == g.user.id).order_by(TailorOrder.updated_at.desc())).all()
    return jsonify({"orders": [_order_out(o, t, as_tailor=False) for o, t in rows]})


@bp.get("/tailor/orders")
@login_required
def shop_orders():
    t = _my_shop()
    q = select(TailorOrder).where(TailorOrder.tailor_id == t.id)
    st = request.args.get("status")
    if st == "open":
        q = q.where(TailorOrder.status.not_in(CLOSED))
    elif st == "closed":
        q = q.where(TailorOrder.status.in_(CLOSED))
    rows = SessionLocal.scalars(q.order_by(TailorOrder.updated_at.desc()).limit(300)).all()
    counts = dict(SessionLocal.execute(select(TailorOrder.status, func.count()).where(TailorOrder.tailor_id == t.id)
                                       .group_by(TailorOrder.status)).all())
    return jsonify({"orders": [_order_out(o, t, as_tailor=True) for o in rows], "counts": counts})


@bp.get("/orders/<code>")
@login_required
def order(code: str):
    o, t, as_tailor = _order_for(code)
    return jsonify({"order": _order_out(o, t, as_tailor, full=True), "asTailor": as_tailor})


class MoveIn(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)
    status: str
    note: str | None = Field(default=None, max_length=300)
    quoteInr: int | None = Field(default=None, ge=10, le=100000)
    dueDate: str | None = None


@bp.post("/orders/<code>/status")
@login_required
def move(code: str):
    o, t, as_tailor = _order_for(code)
    try:
        b = MoveIn.model_validate(_json())
    except ValidationError as e:
        raise _invalid(e)
    allowed = (TAILOR_MOVES if as_tailor else CUSTOMER_MOVES).get(o.status, ())
    if b.status not in allowed:
        who = "The tailor" if as_tailor else "You"
        raise ApiError(409, "bad_move", f"{who} can't change an order from {STATUS_LABEL[o.status].lower()} to {STATUS_LABEL.get(b.status, b.status).lower()}.")
    if b.status == "accepted":
        if b.quoteInr is None or not b.dueDate:
            raise ApiError(422, "invalid_input", "Give your price and the date it will be ready.")
        try:
            due = datetime.fromisoformat(b.dueDate)
        except ValueError:
            raise ApiError(422, "invalid_input", "dueDate: use YYYY-MM-DD.")
        today = utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
        if not today <= due <= today + timedelta(days=120):
            raise ApiError(422, "invalid_input", "The ready date must be between today and 120 days from now.")
        o.quote_inr, o.due_date = b.quoteInr, due
    o.status = b.status
    if b.status in CLOSED and o.measurements is not None:
        o.measurements = None                       # the tailor no longer needs them
        o.measurements_wiped_at = utcnow()
    _event(o, b.status, by_tailor=as_tailor, note=b.note or None)
    o.updated_at = utcnow()
    SessionLocal.commit()
    return jsonify({"order": _order_out(o, t, as_tailor, full=True)})


@bp.post("/orders/<code>/messages")
@login_required
@limiter.limit("60 per minute")
def message(code: str):
    o, t, as_tailor = _order_for(code)
    if o.status in ("declined", "cancelled"):
        raise ApiError(409, "closed", "This order is closed.")
    body = " ".join(str(_json().get("body") or "").split())
    if not 1 <= len(body) <= 1000:
        raise ApiError(422, "invalid_input", "Write a message of 1 to 1000 characters.")
    if SessionLocal.scalar(select(func.count()).select_from(OrderMessage).where(OrderMessage.order_id == o.id)) >= MAX_MESSAGES:
        raise ApiError(409, "too_many", "This order has reached its message limit.")
    SessionLocal.add(OrderMessage(order_id=o.id, sender_id=g.user.id, from_tailor=as_tailor, body=body))
    o.updated_at = utcnow()
    SessionLocal.commit()
    return jsonify({"order": _order_out(o, t, as_tailor, full=True)}), 201


@bp.post("/orders/<code>/rating")
@login_required
def rate(code: str):
    o, t, as_tailor = _order_for(code)
    if as_tailor:
        raise ApiError(403, "forbidden", "Only the customer can rate an order.")
    if o.status != "delivered":
        raise ApiError(409, "not_delivered", "You can rate the tailor once the order is delivered.")
    if o.rating is not None:
        raise ApiError(409, "already_rated", "You've already rated this order.")
    data = _json()
    r = data.get("rating")
    if not isinstance(r, int) or not 1 <= r <= 5:
        raise ApiError(422, "invalid_input", "Give 1 to 5 stars.")
    review = " ".join(str(data.get("review") or "").split())[:300] or None
    o.rating, o.review, o.rated_at = r, review, utcnow()
    SessionLocal.commit()
    return jsonify({"order": _order_out(o, t, as_tailor=False, full=True)})


@bp.get("/orders/<code>/spec")
@login_required
def order_spec(code: str):
    """The spec sheet for a stitching order, from the measurements shared with it."""
    o, t, as_tailor = _order_for(code)
    if not o.design_params:
        raise ApiError(404, "no_design", "This order isn't for a FitVerse design.")
    if as_tailor and o.status not in SHARED:
        raise ApiError(403, "not_shared", "You'll see the measurements once you accept the order."
                       if o.status == "requested" else "This order is closed, so its measurements were removed.")
    values = o.measurements if o.measurements is not None else (None if as_tailor else _latest_values(g.user.id))
    body, filled = ds.complete_body(values)
    return jsonify({"spec": ds.spec(o.design_params, body), "design": {"name": o.design_name, "params": o.design_params},
                    "filled": filled if values else list(ds.STANDARD_M), "for": _first(SessionLocal.get(User, o.customer_id)),
                    "code": o.code})
