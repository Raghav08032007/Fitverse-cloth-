"""Phase 18 · Wording review.

Native speakers who review the app (reviewers) switch on review mode, tap any text, and suggest
better wording for it in their language. FitVerse staff approve, edit or reject each suggestion in
the admin console. Approved wording replaces the built-in text for everyone, without a code change.

A line of text is identified as "key~hash", where hash is FNV-1a (32-bit, UTF-8) of its English text.
The web app computes the same id. If the English is later rewritten, the id changes, so wording
approved for the old English stops applying by itself rather than translating something else.

Every suggestion must keep the English text's {blanks} and <b>marks</b> exactly, so approved
wording can never break a sentence the app fills in.
"""

from __future__ import annotations

import re
from collections import Counter

from flask import Blueprint, g, jsonify, request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select

from .auth import login_required
from . import serverwords
from .db import SessionLocal, utcnow
from .errors import ApiError
from .extensions import limiter
from .i18n import LANGS
from .models import User, WordingLine, WordingSuggestion

bp = Blueprint("wording", __name__)

LINE_ID = re.compile(r"[\w.\-]{1,100}~[0-9a-f]{8}")
BLANK = re.compile(r"\{(\w+)\}")
MARKERS = re.compile("[\u2061-\u2064]")          # the invisible marks review mode puts round each line on screen
MAX_LEN = 1200


def line_hash(english: str) -> str:
    """FNV-1a, 32-bit, over the UTF-8 bytes. Must match lineId() in web/src/lib/i18n.tsx."""
    h = 0x811C9DC5
    for b in english.encode("utf-8"):
        h ^= b
        h = (h * 0x01000193) & 0xFFFFFFFF
    return f"{h:08x}"


def line_id(key: str, english: str) -> str:
    return f"{key}~{line_hash(english)}"


def clean(text: str) -> str:
    return MARKERS.sub("", text).replace("\r\n", "\n").strip()


def _paired_tags(s: str) -> list[str] | None:
    """The text's <tag> marks, if every one is closed in the right order (None when they aren't)."""
    open_, names = [], []
    for m in re.finditer(r"<(/?)(\w+)>", s):
        if not m.group(1):
            open_.append(m.group(2))
            names.append(m.group(2))
        elif not open_ or open_.pop() != m.group(2):
            return None
    return None if open_ else sorted(names)


def problems(english: str, text: str, before: str | None = None, built_in: str | None = None) -> list[str]:
    """Why a suggestion can't be used (empty when it can). Same rules as the web app's check
    (web/src/lib/wordingRules.ts): blanks as in the English or in the built-in translation; marks the
    same and properly paired, in any order."""
    out = []
    if not text:
        out.append("This field is required.")
        return out
    if len(text) > MAX_LEN:
        out.append("This is too long.")
    blanks = Counter(BLANK.findall(text))
    if blanks != Counter(BLANK.findall(english)) and (built_in is None or blanks != Counter(BLANK.findall(built_in))):
        out.append("Keep every blank in curly brackets, such as {size}, exactly as in the English text.")
    tags = _paired_tags(text)
    if tags is None or tags != _paired_tags(english):
        out.append("Keep the marked words (<b>…</b>) as in the English text.")
    if before is not None and text == before.strip():
        out.append("That's the same as the wording now.")
    return out


def langs_of(user: User | None) -> list[str]:
    return [x for x in ((user.review_langs or "") if user else "").split(",") if x in LANGS]


def _iso(d):
    return d.isoformat() + "Z" if d else None


def suggestion_out(s: WordingSuggestion, reviewer: User | None = None, live: WordingLine | None = None) -> dict:
    out = {"id": s.id, "lang": s.lang, "lineId": s.line_id, "key": s.key, "english": s.english, "before": s.before,
           "text": s.text, "note": s.note, "page": s.page, "status": s.status, "reason": s.reason,
           "createdAt": _iso(s.created_at), "decidedAt": _iso(s.decided_at)}
    if reviewer is not None or live is not None:
        out["reviewer"] = reviewer.name if reviewer else None
        out["liveNow"] = live.text if live else None
    return out


def line_out(w: WordingLine) -> dict:
    return {"id": w.id, "lang": w.lang, "lineId": w.line_id, "key": w.key, "english": w.english, "before": w.before,
            "text": w.text, "approvedBy": w.approved_by, "updatedAt": _iso(w.updated_at)}


# ------------------------------------------------------------------ everyone: approved wording

@bp.get("/wording/<lang>")
@limiter.limit("600 per hour")
def live_wording(lang: str):
    """Approved wording for one language: {lineId: text}. Public: it is text everyone sees anyway."""
    if lang not in LANGS:
        raise ApiError(404, "not_found", "Not found.")
    rows = SessionLocal.execute(select(WordingLine.line_id, WordingLine.text, WordingLine.updated_at)
                                .where(WordingLine.lang == lang, WordingLine.key.not_like("api.%"))).all()   # server lines stay on the server
    version = max((r.updated_at for r in rows), default=None)
    resp = jsonify({"lang": lang, "version": f"{len(rows)}-{_iso(version) or '0'}", "lines": {r.line_id: r.text for r in rows}})
    resp.headers["Cache-Control"] = "private, max-age=60"          # browsers may keep it a minute; never a shared cache
    return resp


# ------------------------------------------------------------------ reviewers

class SuggestionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    lang: str = Field(min_length=2, max_length=2)
    lineId: str = Field(min_length=10, max_length=120)
    key: str = Field(min_length=1, max_length=100)
    english: str = Field(min_length=1, max_length=MAX_LEN)
    before: str = Field(max_length=MAX_LEN * 2)
    builtIn: str | None = Field(default=None, max_length=MAX_LEN * 2)    # the app's own translation, before any approved wording
    text: str = Field(max_length=MAX_LEN * 2)
    note: str | None = Field(default=None, max_length=300)
    page: str | None = Field(default=None, max_length=200)


def _reviewer() -> tuple[User, list[str]]:
    user = g.user
    langs = langs_of(user)
    if not langs:
        raise ApiError(403, "not_a_reviewer", "You can suggest wording only for your review languages.")
    return user, langs


@bp.get("/wording/review")
@login_required
def my_review():
    user, langs = _reviewer()
    rows = SessionLocal.scalars(select(WordingSuggestion).where(WordingSuggestion.user_id == user.id)
                                .order_by(WordingSuggestion.id.desc()).limit(300)).all()
    return jsonify({"languages": langs, "suggestions": [suggestion_out(s) for s in rows]})


@bp.post("/wording/suggestions")
@login_required
@limiter.limit("240 per hour")
def suggest():
    user, langs = _reviewer()
    body = SuggestionIn.model_validate(request.get_json(silent=True) or {})
    if body.lang not in langs:
        raise ApiError(403, "not_a_reviewer", "You can suggest wording only for your review languages.")
    english, text, before = clean(body.english), clean(body.text), clean(body.before)
    if not LINE_ID.fullmatch(body.lineId) or body.lineId != line_id(body.key, english):
        raise ApiError(422, "invalid_input", "Please check the highlighted fields.", {"lineId": "This line isn't one of FitVerse's."})
    built_in = clean(body.builtIn) if body.builtIn else None
    if body.key.startswith("api."):                    # a server line: it must be one, and the server knows its built-in text
        line = serverwords.find(body.key, english)
        built_in = line.built.get(body.lang) if line else None
        if built_in is None:
            raise ApiError(422, "invalid_input", "Please check the highlighted fields.", {"lineId": "This line isn't one of FitVerse's."})
    found = problems(english, text, before, built_in=built_in)
    if found:
        raise ApiError(422, "invalid_wording", found[0], {"text": found[0]})
    page = (body.page or "").split("?")[0].split("#")[0][:200] or None             # the path only: no tokens or codes
    # one open suggestion per reviewer per line: a new one replaces their earlier pending one
    old = SessionLocal.scalar(select(WordingSuggestion).where(
        WordingSuggestion.user_id == user.id, WordingSuggestion.lang == body.lang,
        WordingSuggestion.line_id == body.lineId, WordingSuggestion.status == "pending"))
    if old:
        old.status, old.decided_at = "withdrawn", utcnow()
    s = WordingSuggestion(lang=body.lang, line_id=body.lineId, key=body.key, english=english, before=before, text=text,
                          note=(body.note or "").strip() or None, page=page, user_id=user.id)
    SessionLocal.add(s)
    SessionLocal.commit()
    return jsonify({"suggestion": suggestion_out(s)}), 201


@bp.get("/wording/server-lines/<lang>")
@login_required
def server_lines(lang: str):
    """Every server sentence in a language the reviewer reviews (messages, fit sentences, notes, emails)."""
    _, langs = _reviewer()
    if lang not in langs:
        raise ApiError(403, "not_a_reviewer", "You can suggest wording only for your review languages.")
    return jsonify({"lang": lang, "groups": serverwords.GROUPS, "lines": serverwords.lines_for(lang)})


@bp.delete("/wording/suggestions/<int:sid>")
@login_required
def withdraw(sid: int):
    user, _ = _reviewer()
    s = SessionLocal.get(WordingSuggestion, sid)
    if s is None or s.user_id != user.id:
        raise ApiError(404, "not_found", "Not found.")
    if s.status == "pending":
        s.status, s.decided_at = "withdrawn", utcnow()
        SessionLocal.commit()
    return "", 204


# ------------------------------------------------------------------ FitVerse staff (admin console)

def _register(admin_bp: Blueprint) -> None:
    from .admin import admin_required, audit

    @admin_bp.get("/admin/wording")
    @admin_required
    def admin_queue():
        status = request.args.get("status", "pending")
        lang = request.args.get("lang")
        q = select(WordingSuggestion, User).outerjoin(User, User.id == WordingSuggestion.user_id)
        if status in ("pending", "approved", "rejected"):
            q = q.where(WordingSuggestion.status == status)
        if lang in LANGS:
            q = q.where(WordingSuggestion.lang == lang)
        rows = SessionLocal.execute(q.order_by(WordingSuggestion.id.desc() if status != "pending" else WordingSuggestion.id).limit(300)).all()
        live = {(w.lang, w.line_id): w for w in SessionLocal.scalars(select(WordingLine).where(
            WordingLine.line_id.in_({s.line_id for s, _ in rows} or {""})))}
        counts = dict(SessionLocal.execute(select(WordingSuggestion.lang, func.count()).where(WordingSuggestion.status == "pending")
                                           .group_by(WordingSuggestion.lang)).all())
        return jsonify({"suggestions": [suggestion_out(s, u, live.get((s.lang, s.line_id))) | {"reviewer": u.name if u else None} for s, u in rows],
                        "pending": counts})

    class Decision(BaseModel):
        model_config = ConfigDict(extra="forbid")
        text: str | None = Field(default=None, max_length=MAX_LEN * 2)
        reason: str | None = Field(default=None, max_length=300)

    def _pending(sid: int) -> WordingSuggestion:
        s = SessionLocal.get(WordingSuggestion, sid)
        if s is None:
            raise ApiError(404, "not_found", "Not found.")
        if s.status != "pending":
            raise ApiError(409, "already_decided", "Someone has already decided this suggestion.")
        return s

    @admin_bp.post("/admin/wording/<int:sid>/approve")
    @admin_required
    def admin_approve(sid: int):
        s = _pending(sid)
        d = Decision.model_validate(request.get_json(silent=True) or {})
        text = clean(d.text) if d.text is not None else s.text
        line = serverwords.find(s.key, s.english) if s.key.startswith("api.") else None
        found = problems(s.english, text, built_in=line.built.get(s.lang) if line else s.before)
        if found:
            raise ApiError(422, "invalid_wording", found[0], {"text": found[0]})
        w = SessionLocal.scalar(select(WordingLine).where(WordingLine.lang == s.lang, WordingLine.line_id == s.line_id))
        if w is None:
            w = WordingLine(lang=s.lang, line_id=s.line_id, key=s.key, english=s.english, before=s.before)
            SessionLocal.add(w)
        w.text, w.suggestion_id, w.approved_by, w.updated_at = text, s.id, g.user.email, utcnow()
        s.status, s.decided_by, s.decided_at = "approved", g.user.email, utcnow()
        if text != s.text:
            s.reason = f"Approved with changes: {text}"[:300]
        audit("approve_wording", f"wording:{s.id}", f"{s.lang} {s.key}: {text}")
        SessionLocal.commit()
        serverwords.refresh()
        return jsonify({"suggestion": suggestion_out(s), "line": line_out(w)})

    @admin_bp.post("/admin/wording/<int:sid>/reject")
    @admin_required
    def admin_reject(sid: int):
        s = _pending(sid)
        d = Decision.model_validate(request.get_json(silent=True) or {})
        s.status, s.decided_by, s.decided_at, s.reason = "rejected", g.user.email, utcnow(), (d.reason or "").strip() or None
        audit("reject_wording", f"wording:{s.id}", f"{s.lang} {s.key}" + (f": {s.reason}" if s.reason else ""))
        SessionLocal.commit()
        return jsonify({"suggestion": suggestion_out(s)})

    @admin_bp.get("/admin/wording/live")
    @admin_required
    def admin_live():
        q = select(WordingLine)
        lang = request.args.get("lang")
        if lang in LANGS:
            q = q.where(WordingLine.lang == lang)
        return jsonify({"lines": [line_out(w) for w in SessionLocal.scalars(q.order_by(WordingLine.updated_at.desc()).limit(500))]})

    @admin_bp.delete("/admin/wording/live/<int:wid>")
    @admin_required
    def admin_undo(wid: int):
        w = SessionLocal.get(WordingLine, wid)
        if w is None:
            raise ApiError(404, "not_found", "Not found.")
        audit("undo_wording", f"wording-line:{w.id}", f"{w.lang} {w.key}: back to {w.before}")
        SessionLocal.delete(w)
        SessionLocal.commit()
        serverwords.refresh()
        return "", 204

    @admin_bp.get("/admin/reviewers")
    @admin_required
    def admin_reviewers():
        users = SessionLocal.scalars(select(User).where(User.review_langs.is_not(None), User.review_langs != "").order_by(User.email)).all()
        counts = dict(SessionLocal.execute(select(WordingSuggestion.user_id, func.count()).where(WordingSuggestion.status != "withdrawn")
                                           .group_by(WordingSuggestion.user_id)).all())
        return jsonify({"reviewers": [{"id": u.id, "name": u.name, "email": u.email, "languages": langs_of(u),
                                       "suggestions": counts.get(u.id, 0)} for u in users]})

    class ReviewerIn(BaseModel):
        model_config = ConfigDict(extra="forbid")
        email: str = Field(min_length=3, max_length=254)
        languages: list[str] = Field(max_length=6)

    @admin_bp.put("/admin/reviewers")
    @admin_required
    def admin_set_reviewer():
        body = ReviewerIn.model_validate(request.get_json(silent=True) or {})
        user = SessionLocal.scalar(select(User).where(User.email == body.email.strip().lower()))
        if user is None:
            raise ApiError(404, "no_account", "There's no FitVerse account with that email. They need to sign up first.")
        langs = [code for code in LANGS if code in set(body.languages)]
        user.review_langs = ",".join(langs) or None
        audit("set_reviewer", f"user:{user.id}", f"{user.email}: {', '.join(langs) or 'no longer a reviewer'}")
        SessionLocal.commit()
        return jsonify({"reviewer": {"id": user.id, "name": user.name, "email": user.email, "languages": langs}})


from .admin import bp as _admin_bp  # noqa: E402  (admin routes share the admin blueprint's rules)

_register(_admin_bp)
