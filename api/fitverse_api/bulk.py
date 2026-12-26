"""Phase 8 · Bulk Fitting: size a whole school, hospital or company from one link.

The organiser picks the garment and a size chart: the uniform supplier's own chart (typed in),
one of their Brand Hub products, or FitVerse's standard chart. Each person opens the link and
either uses their saved measurements (signed in) or types the few that matter. They get their
size straight away; the organiser gets a size breakdown and a CSV for the supplier.

Privacy: the organiser sees each person's name, reference, size and any tailor fix. Measurements
are shown to the organiser only for people who tick "share my measurements".
"""

from __future__ import annotations

import csv
import io
import secrets

from flask import Blueprint, Response, g, jsonify, request
from sqlalchemy import func, select

from . import fit as fitlib
from .auth import current_user, login_required
from .db import SessionLocal
from .errors import ApiError
from .extensions import limiter
from .models import BodyProfile, Brand, BulkGroup, BulkMember, Product, ProductSize, User

bp = Blueprint("bulk", __name__)

MAX_GROUPS = 50
MAX_MEMBERS = 5000
FIELD_LIMITS = {"chest": (50, 170), "waist": (40, 170), "hip": (50, 180), "shoulder": (25, 60), "sleeve": (35, 80), "inseam": (50, 100)}
FIELD_LABEL = {"chest": "Chest", "waist": "Waist", "hip": "Hips", "shoulder": "Shoulder width", "sleeve": "Sleeve length", "inseam": "Inside leg"}
GIRTHS = ("chest", "waist", "hip")


def _json() -> dict:
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError(400, "bad_request", "Expected a JSON body.")
    return data


def _text(v, n: int) -> str:
    return " ".join(str(v or "").split())[:n]


def fields_for(category: str) -> tuple[list[str], list[str]]:
    """(required, optional) body measurements for a garment."""
    zones = list(fitlib.CATEGORIES[category])
    req = [z for z in zones if z in GIRTHS]
    return req, [z for z in zones if z not in GIRTHS]


def _chart_in(raw, category: str) -> list[dict]:
    if not isinstance(raw, list) or not 2 <= len(raw) <= 12:
        raise ApiError(422, "invalid_input", "A size chart needs 2 to 12 sizes.")
    req, opt = fields_for(category)
    out, seen = [], set()
    for row in raw:
        if not isinstance(row, dict):
            raise ApiError(422, "invalid_input", "Each size needs a label and measurements.")
        label = _text(row.get("label"), 12).upper()
        if not label or label in seen:
            raise ApiError(422, "invalid_input", "Each size needs its own label.")
        seen.add(label)
        r = {"label": label}
        for z in req + opt:
            v = row.get(z)
            if v in (None, ""):
                if z in req:
                    raise ApiError(422, "invalid_input", f"Size {label}: the garment's {FIELD_LABEL[z].lower()} is needed.")
                continue
            try:
                v = float(v)
            except (TypeError, ValueError):
                raise ApiError(422, "invalid_input", f"Size {label}: {FIELD_LABEL[z].lower()} must be a number (cm).")
            lo, hi = FIELD_LIMITS[z]
            if not lo <= v <= hi + 40:
                raise ApiError(422, "invalid_input", f"Size {label}: {FIELD_LABEL[z].lower()} of {v:g} cm looks wrong.")
            r[z] = round(v, 1)
        out.append(r)
    return out


def _group_out(gr: BulkGroup, members: int | None = None, full: bool = False) -> dict:
    req, opt = fields_for(gr.category)
    out = {"id": gr.id, "code": gr.code, "name": gr.name, "organisation": gr.organisation, "category": gr.category,
           "categoryLabel": fitlib.CATEGORY_LABEL[gr.category], "style": gr.style, "chartSource": gr.chart_source,
           "sizes": [r["label"] for r in gr.chart], "refLabel": gr.ref_label, "closed": gr.closed,
           "required": [{"key": z, "label": FIELD_LABEL[z]} for z in req],
           "optional": [{"key": z, "label": FIELD_LABEL[z]} for z in opt],
           "createdAt": gr.created_at.isoformat() + "Z"}
    if members is not None:
        out["members"] = members
    if full:
        out["chart"] = gr.chart
    return out


def _counts(ids: list[int]) -> dict[int, int]:
    if not ids:
        return {}
    return dict(SessionLocal.execute(select(BulkMember.group_id, func.count()).where(BulkMember.group_id.in_(ids))
                                     .group_by(BulkMember.group_id)).all())


@bp.get("/bulk/charts/standard")
def standard_chart():
    cat = request.args.get("category", "shirt")
    style = request.args.get("style", "regular")
    if cat not in fitlib.CATEGORIES or style not in fitlib.STYLE_SHIFT:
        raise ApiError(422, "invalid_input", "Unknown garment or style.")
    req, opt = fields_for(cat)
    return jsonify({"chart": fitlib.standard_chart(cat, style),
                    "fields": [{"key": z, "label": FIELD_LABEL[z], "required": z in req} for z in req + opt]})


@bp.get("/bulk")
@login_required
def my_groups():
    rows = SessionLocal.scalars(select(BulkGroup).where(BulkGroup.owner_id == g.user.id).order_by(BulkGroup.id.desc())).all()
    n = _counts([r.id for r in rows])
    return jsonify({"groups": [_group_out(r, n.get(r.id, 0)) for r in rows],
                    "categories": [{"key": k, "label": v} for k, v in fitlib.CATEGORY_LABEL.items()]})


@bp.post("/bulk")
@login_required
@limiter.limit("30 per hour")
def create_group():
    data = _json()
    if SessionLocal.scalar(select(func.count()).select_from(BulkGroup).where(BulkGroup.owner_id == g.user.id)) >= MAX_GROUPS:
        raise ApiError(422, "too_many", f"You can run up to {MAX_GROUPS} fittings. Delete old ones first.")
    name, org = _text(data.get("name"), 80), _text(data.get("organisation"), 80)
    if len(name) < 2 or len(org) < 2:
        raise ApiError(422, "invalid_input", "Give the fitting a name and say which organisation it's for.")
    cat, style = data.get("category"), data.get("style", "regular")
    if cat not in fitlib.CATEGORIES:
        raise ApiError(422, "invalid_input", "Pick the garment.")
    if style not in fitlib.STYLE_SHIFT:
        raise ApiError(422, "invalid_input", "Style is slim, regular or relaxed.")
    source = data.get("chartSource", "standard")
    if source == "standard":
        chart = fitlib.standard_chart(cat, style)
    elif source == "custom":
        chart = _chart_in(data.get("chart"), cat)
    elif source == "product":
        b = SessionLocal.scalar(select(Brand).where(Brand.owner_id == g.user.id))
        p = SessionLocal.get(Product, data.get("productId")) if isinstance(data.get("productId"), int) else None
        if b is None or p is None or p.brand_id != b.id:
            raise ApiError(404, "not_found", "That product isn't in your Brand Hub.")
        cat, style = p.category, p.fit_style
        sizes = SessionLocal.scalars(select(ProductSize).where(ProductSize.product_id == p.id).order_by(ProductSize.position)).all()
        chart = [{"label": s.label, **s.values()} for s in sizes]
        if len(chart) < 2:
            raise ApiError(422, "invalid_input", "That product needs at least 2 sizes.")
    else:
        raise ApiError(422, "invalid_input", "Chart source is standard, custom or product.")
    gr = BulkGroup(owner_id=g.user.id, name=name, organisation=org, code=secrets.token_urlsafe(8)[:10], category=cat,
                   style=style, chart=chart, chart_source=source, ref_label=_text(data.get("refLabel"), 40) or None)
    SessionLocal.add(gr)
    SessionLocal.commit()
    return jsonify({"group": _group_out(gr, 0, full=True)}), 201


def _mine(gid: int) -> BulkGroup:
    gr = SessionLocal.get(BulkGroup, gid)
    if gr is None or gr.owner_id != g.user.id:
        raise ApiError(404, "not_found", "That fitting doesn't exist.")
    return gr


def _member_out(m: BulkMember, organiser: bool) -> dict:
    out = {"id": m.id, "name": m.name, "ref": m.ref, "size": m.size, "verdict": m.verdict, "alteration": m.alteration,
           "source": m.source, "shared": m.share_measurements, "at": m.created_at.isoformat() + "Z"}
    if not organiser or m.share_measurements:
        out["measurements"] = m.body
    return out


@bp.get("/bulk/<int:gid>")
@login_required
def group(gid: int):
    gr = _mine(gid)
    members = SessionLocal.scalars(select(BulkMember).where(BulkMember.group_id == gr.id).order_by(BulkMember.name, BulkMember.id)).all()
    order = {r["label"]: i for i, r in enumerate(gr.chart)}
    counts = {r["label"]: 0 for r in gr.chart}
    for m in members:
        counts[m.size] = counts.get(m.size, 0) + 1
    return jsonify({"group": _group_out(gr, len(members), full=True),
                    "sizeCounts": [{"size": k, "count": v} for k, v in sorted(counts.items(), key=lambda kv: order.get(kv[0], 99))],
                    "needsFix": sum(1 for m in members if m.verdict != "green"),
                    "members": [_member_out(m, organiser=True) for m in members]})


@bp.patch("/bulk/<int:gid>")
@login_required
def update_group(gid: int):
    gr = _mine(gid)
    data = _json()
    if "closed" in data:
        gr.closed = bool(data["closed"])
    if "name" in data:
        n = _text(data["name"], 80)
        if len(n) < 2:
            raise ApiError(422, "invalid_input", "Give the fitting a name.")
        gr.name = n
    SessionLocal.commit()
    return jsonify({"group": _group_out(gr, _counts([gr.id]).get(gr.id, 0), full=True)})


@bp.delete("/bulk/<int:gid>")
@login_required
def delete_group(gid: int):
    SessionLocal.delete(_mine(gid))
    SessionLocal.commit()
    return "", 204


@bp.delete("/bulk/<int:gid>/members/<int:mid>")
@login_required
def delete_member(gid: int, mid: int):
    gr = _mine(gid)
    m = SessionLocal.get(BulkMember, mid)
    if m is None or m.group_id != gr.id:
        raise ApiError(404, "not_found", "That person isn't in this fitting.")
    SessionLocal.delete(m)
    SessionLocal.commit()
    return "", 204


@bp.get("/bulk/<int:gid>/csv")
@login_required
def group_csv(gid: int):
    gr = _mine(gid)
    members = SessionLocal.scalars(select(BulkMember).where(BulkMember.group_id == gr.id).order_by(BulkMember.name, BulkMember.id)).all()
    req, opt = fields_for(gr.category)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Name", gr.ref_label or "Reference", "Size", "Fit", "Tailor fix"] + [f"{FIELD_LABEL[z]} (cm)" for z in req + opt])
    for m in members:
        vals = [m.body.get(z, "") if m.share_measurements else "" for z in req + opt]
        w.writerow([_safe(m.name), _safe(m.ref or ""), m.size, {"green": "Good fit", "amber": "Close", "red": "Poor"}[m.verdict],
                    _safe(m.alteration or "")] + vals)
    fname = "".join(c if c.isalnum() else "-" for c in gr.name)[:40] or "fitting"
    return Response("﻿" + buf.getvalue(), mimetype="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="{fname}-sizes.csv"'})


def _safe(s: str) -> str:
    """Stop spreadsheet formula injection from names people typed."""
    return "'" + s if s[:1] in ("=", "+", "-", "@", "\t", "\r") else s


# ------------------------------------------------------------------ the public link

def _open_group(code: str) -> BulkGroup:
    gr = SessionLocal.scalar(select(BulkGroup).where(BulkGroup.code == code))
    if gr is None:
        raise ApiError(404, "not_found", "That fitting link isn't valid.")
    return gr


@bp.get("/fit/<code>")
@limiter.limit("240 per minute")
def public_group(code: str):
    gr = _open_group(code)
    user = current_user()
    out = {"group": _group_out(gr), "signedIn": user is not None, "me": None, "hasMeasurements": False}
    if user is not None:
        m = SessionLocal.scalar(select(BulkMember).where(BulkMember.group_id == gr.id, BulkMember.user_id == user.id)
                                .order_by(BulkMember.id.desc()).limit(1))
        out["me"] = _member_out(m, organiser=False) if m else None
        out["hasMeasurements"] = SessionLocal.scalar(select(BodyProfile.id).where(BodyProfile.user_id == user.id).limit(1)) is not None
        out["name"] = user.name
    return jsonify(out)


def size_for(gr: BulkGroup, body: dict) -> tuple[str, str, str | None, list]:
    best, fits = fitlib.recommend(body, [(r["label"], {k: v for k, v in r.items() if k != "label"}) for r in gr.chart],
                                  gr.category, gr.style)
    if best is None:
        raise ApiError(422, "invalid_input", "We couldn't size you with these measurements.")
    return best.label, best.verdict, fitlib.alteration(best), best.zones


@bp.post("/fit/<code>")
@limiter.limit("30 per hour")
def join(code: str):
    gr = _open_group(code)
    if gr.closed:
        raise ApiError(409, "closed", "This fitting has closed. Ask the organiser.")
    user = current_user()
    data = _json()
    req, opt = fields_for(gr.category)
    if data.get("useProfile"):
        if user is None:
            raise ApiError(401, "not_signed_in", "Sign in to use your saved measurements.")
        prof = SessionLocal.scalar(select(BodyProfile).where(BodyProfile.user_id == user.id)
                                   .order_by(BodyProfile.created_at.desc(), BodyProfile.id.desc()).limit(1))
        if prof is None:
            raise ApiError(409, "no_measurements", "You have no saved measurements yet: type them in instead.")
        vals = prof.to_public()["values"]
        body = {z: round(float(vals[z]), 1) for z in req + opt if vals.get(z)}
        missing = [FIELD_LABEL[z].lower() for z in req if z not in body]
        if missing:
            raise ApiError(409, "missing", f"Your saved measurements don't have your {', '.join(missing)}: type them in instead.")
        source = "profile"
    else:
        raw = data.get("measurements") or {}
        body = {}
        for z in req + opt:
            v = raw.get(z) if isinstance(raw, dict) else None
            if v in (None, ""):
                if z in req:
                    raise ApiError(422, "invalid_input", f"Type your {FIELD_LABEL[z].lower()} in cm.", {z: "required"})
                continue
            try:
                v = float(v)
            except (TypeError, ValueError):
                raise ApiError(422, "invalid_input", f"{FIELD_LABEL[z]} must be a number (cm).", {z: "number"})
            lo, hi = FIELD_LIMITS[z]
            if not lo <= v <= hi:
                raise ApiError(422, "invalid_input", f"A {FIELD_LABEL[z].lower()} of {v:g} cm looks wrong: measure again in cm.", {z: "range"})
            body[z] = round(v, 1)
        source = "typed"
    name = _text(data.get("name"), 80) or (user.name if user else "")
    if len(name) < 2:
        raise ApiError(422, "invalid_input", "Type your name.", {"name": "required"})
    ref = _text(data.get("ref"), 40) or None
    if gr.ref_label and not ref:
        raise ApiError(422, "invalid_input", f"Type your {gr.ref_label.lower()}.", {"ref": "required"})

    size, verdict, alteration, zones = size_for(gr, body)
    # One entry per person: per reference when the fitting asks for one (a parent or a teacher
    # may enter several people), else per account. Typing the same reference again updates it.
    m = None
    if ref:
        m = SessionLocal.scalar(select(BulkMember).where(BulkMember.group_id == gr.id, BulkMember.ref == ref)
                                .order_by(BulkMember.id).limit(1))
        if m is not None and m.user_id is not None and (user is None or m.user_id != user.id):
            raise ApiError(409, "ref_taken", f"Someone has already used that {(gr.ref_label or 'reference').lower()}. Ask {gr.organisation} to remove it if it's yours.")
    elif user is not None:
        m = SessionLocal.scalar(select(BulkMember).where(BulkMember.group_id == gr.id, BulkMember.user_id == user.id,
                                                         BulkMember.ref.is_(None)).limit(1))
    if m is None:
        if SessionLocal.scalar(select(func.count()).select_from(BulkMember).where(BulkMember.group_id == gr.id)) >= MAX_MEMBERS:
            raise ApiError(409, "full", "This fitting is full.")
        m = BulkMember(group_id=gr.id, user_id=user.id if user else None)
        SessionLocal.add(m)
    m.name, m.ref, m.body, m.source = name, ref, body, source
    m.size, m.verdict, m.alteration = size, verdict, alteration
    m.share_measurements = bool(data.get("shareMeasurements"))
    SessionLocal.commit()
    return jsonify({"me": _member_out(m, organiser=False),
                    "zones": [{"zone": z.zone, "status": z.status, "ease": z.ease} for z in zones]}), 201


@bp.delete("/fit/<code>/me")
@login_required
def leave(code: str):
    gr = _open_group(code)
    for m in SessionLocal.scalars(select(BulkMember).where(BulkMember.group_id == gr.id, BulkMember.user_id == g.user.id)):
        SessionLocal.delete(m)
    SessionLocal.commit()
    return "", 204


_ = User
