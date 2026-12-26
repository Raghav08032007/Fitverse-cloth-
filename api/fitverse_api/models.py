from datetime import datetime

from sqlalchemy import BigInteger, Boolean, DateTime, Double, Float, ForeignKey, Index, Integer, JSON, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base, TimestampMixin, utcnow

MEASUREMENT_FIELDS = ("height", "neck", "shoulder", "chest", "waist", "hip", "thigh", "sleeve", "torso", "inseam", "outseam")


class User(TimestampMixin, Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    # Bumped on sign-out-everywhere or password change, which invalidates every session token.
    token_version: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    # When the user accepted the privacy terms at sign-up (DPDP consent record).
    privacy_accepted_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    # FitVerse staff: the admin console. Granted only from the server (python manage.py admin grant).
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0", nullable=False)
    # Shopper language (en, ta, hi, te, kn, ml), None until they choose: the app's language after sign-in, and emails.
    language: Mapped[str | None] = mapped_column(String(2), nullable=True)
    # Wording reviewers (Phase 18): the languages they may suggest wording for, "ta,hi". Granted by staff.
    review_langs: Mapped[str | None] = mapped_column(String(20), nullable=True)

    def to_public(self) -> dict:
        return {
            "id": self.id,
            "email": self.email,
            "name": self.name,
            "language": self.language,
            "createdAt": self.created_at.isoformat() + "Z",
            "isAdmin": bool(self.is_admin),          # only ever sent to the person themselves
            "reviewLanguages": [x for x in (self.review_langs or "").split(",") if x],
        }


class BodyProfile(Base):
    """One saved set of body measurements (cm). Only numbers, never photos.

    Each scan or edit adds a row; the newest row is the current profile, older rows are the
    history. Rows go when the user deletes them or their account (ON DELETE CASCADE).
    """
    __tablename__ = "body_profiles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    source: Mapped[str] = mapped_column(String(16), nullable=False)  # scan | manual | edited
    height: Mapped[float] = mapped_column(Float, nullable=False)
    neck: Mapped[float | None] = mapped_column(Float)
    shoulder: Mapped[float | None] = mapped_column(Float)
    chest: Mapped[float | None] = mapped_column(Float)
    waist: Mapped[float | None] = mapped_column(Float)
    hip: Mapped[float | None] = mapped_column(Float)
    thigh: Mapped[float | None] = mapped_column(Float)
    sleeve: Mapped[float | None] = mapped_column(Float)
    torso: Mapped[float | None] = mapped_column(Float)
    inseam: Mapped[float | None] = mapped_column(Float)
    outseam: Mapped[float | None] = mapped_column(Float)
    confidence: Mapped[dict | None] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    def to_public(self) -> dict:
        return {
            "id": self.id,
            "source": self.source,
            "values": {f: getattr(self, f) for f in MEASUREMENT_FIELDS if getattr(self, f) is not None},
            "confidence": self.confidence or {},
            "createdAt": self.created_at.isoformat() + "Z",
        }


# ---------------------------------------------------------------- Phase 2: Fit Check & Stores

GARMENT_FIELDS = ("chest", "waist", "hip", "shoulder", "sleeve", "length", "inseam")


class Brand(TimestampMixin, Base):
    """A brand or shop. Its owner manages products, tags, keys and insights in Brand Hub."""
    __tablename__ = "brands"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    slug: Mapped[str] = mapped_column(String(60), unique=True, index=True, nullable=False)
    city: Mapped[str | None] = mapped_column(String(60))
    exchange_days: Mapped[int] = mapped_column(Integer, default=15, nullable=False)  # Fit Verified window
    # Billing details for GST invoices (Phase 11). GSTIN is optional (small shops may not have one);
    # the state decides CGST+SGST (same state as FitVerse) or IGST.
    legal_name: Mapped[str | None] = mapped_column(String(120))
    gstin: Mapped[str | None] = mapped_column(String(15))
    state_code: Mapped[str | None] = mapped_column(String(2))
    billing_address: Mapped[str | None] = mapped_column(String(300))
    # Paused by FitVerse staff (abuse, chargebacks): product pages and the widget stop answering.
    paused_at: Mapped[datetime | None] = mapped_column(DateTime)
    pause_reason: Mapped[str | None] = mapped_column(String(200))
    # Referrals (Phase 12): this brand's own code to share, who referred it, and when the referrer
    # was rewarded for it (after this brand's first real payment, once).
    referral_code: Mapped[str | None] = mapped_column(String(12), unique=True)
    referred_by_id: Mapped[int | None] = mapped_column(ForeignKey("brands.id", ondelete="SET NULL"), index=True)
    referral_rewarded_at: Mapped[datetime | None] = mapped_column(DateTime)
    # Set-up checklist (Phase 12): hidden once the owner closes it.
    setup_dismissed_at: Mapped[datetime | None] = mapped_column(DateTime)
    # Results (Phase 13): what one return costs this brand (courier both ways, repacking), for the
    # "money saved" estimate, and whether the owner wants the monthly results email.
    return_cost_inr: Mapped[int] = mapped_column(Integer, default=150, server_default="150", nullable=False)
    results_email: Mapped[bool] = mapped_column(Boolean, default=True, server_default="1", nullable=False)
    # Phase 14: let FitVerse fine-tune this brand's size advice from its own returns; and let shoppers
    # name this brand as the one whose size they know in the Size Translator (name and categories only)
    fit_learning: Mapped[bool] = mapped_column(Boolean, default=True, server_default="1", nullable=False)
    size_reference: Mapped[bool] = mapped_column(Boolean, default=True, server_default="1", nullable=False)

    def to_public(self) -> dict:
        return {"id": self.id, "name": self.name, "slug": self.slug, "city": self.city, "exchangeDays": self.exchange_days}


class Product(TimestampMixin, Base):
    __tablename__ = "products"
    __table_args__ = (UniqueConstraint("brand_id", "sku", name="uq_product_sku"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    brand_id: Mapped[int] = mapped_column(ForeignKey("brands.id", ondelete="CASCADE"), index=True, nullable=False)
    sku: Mapped[str] = mapped_column(String(60), nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    category: Mapped[str] = mapped_column(String(20), nullable=False)
    fit_style: Mapped[str] = mapped_column(String(10), default="regular", nullable=False)  # slim | regular | relaxed
    price_inr: Mapped[int | None] = mapped_column(Integer)
    tag_code: Mapped[str] = mapped_column(String(12), unique=True, index=True, nullable=False)
    image: Mapped[str | None] = mapped_column(String(80))  # file name of the cut-out PNG
    anchors: Mapped[dict | None] = mapped_column(JSON)
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class ProductSize(Base):
    """Real garment measurements (cm, flat measured ×2 for circumferences) of one size."""
    __tablename__ = "product_sizes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), index=True, nullable=False)
    label: Mapped[str] = mapped_column(String(12), nullable=False)
    position: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    chest: Mapped[float | None] = mapped_column(Float)
    waist: Mapped[float | None] = mapped_column(Float)
    hip: Mapped[float | None] = mapped_column(Float)
    shoulder: Mapped[float | None] = mapped_column(Float)
    sleeve: Mapped[float | None] = mapped_column(Float)
    length: Mapped[float | None] = mapped_column(Float)
    inseam: Mapped[float | None] = mapped_column(Float)

    def values(self) -> dict:
        return {f: getattr(self, f) for f in GARMENT_FIELDS if getattr(self, f) is not None}


class ApiKey(Base):
    """Publishable (pk_) keys open the widget on allowed domains; secret (sk_) keys are server
    only. Only a SHA-256 hash of the key is stored; the full key is shown once."""
    __tablename__ = "api_keys"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    brand_id: Mapped[int] = mapped_column(ForeignKey("brands.id", ondelete="CASCADE"), index=True, nullable=False)
    kind: Mapped[str] = mapped_column(String(2), nullable=False)    # pk | sk
    mode: Mapped[str] = mapped_column(String(4), nullable=False)    # live | test
    key_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    last4: Mapped[str] = mapped_column(String(4), nullable=False)
    domains: Mapped[list | None] = mapped_column(JSON)
    usage: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime)

    def to_public(self) -> dict:
        return {"id": self.id, "kind": self.kind, "mode": self.mode, "hint": f"{self.kind}_{self.mode}_••••{self.last4}",
                "domains": self.domains or [], "usage": self.usage, "createdAt": self.created_at.isoformat() + "Z",
                "revoked": self.revoked_at is not None}


class FitVerification(Base):
    """Issued when a shopper's Fit Check for a size is green. The brand honours a free exchange
    for that size if the code is presented within its exchange window."""
    __tablename__ = "fit_verifications"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String(14), unique=True, index=True, nullable=False)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), index=True, nullable=False)
    size_label: Mapped[str] = mapped_column(String(12), nullable=False)
    score: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(10), default="issued", nullable=False)  # issued | redeemed
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    redeemed_at: Mapped[datetime | None] = mapped_column(DateTime)


class StoreEvent(Base):
    """Anonymous activity for insights and usage billing. user_id is kept only for the
    shopper's own history and is removed with their account."""
    __tablename__ = "store_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    brand_id: Mapped[int] = mapped_column(ForeignKey("brands.id", ondelete="CASCADE"), index=True, nullable=False)
    product_id: Mapped[int | None] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(String(12), nullable=False)    # view | fit_check | try_on | qr_scan | verified | return
    source: Mapped[str | None] = mapped_column(String(10))           # link | qr | widget
    size_label: Mapped[str | None] = mapped_column(String(12))
    detail: Mapped[str | None] = mapped_column(String(120))
    key_id: Mapped[int | None] = mapped_column(ForeignKey("api_keys.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True, nullable=False)


# ---------------------------------------------------------------- Phase 4: Wardrobe & Occasions

class WardrobeItem(TimestampMixin, Base):
    """One piece of the user's own clothing: a cut-out photo (no person in it) and its tags."""
    __tablename__ = "wardrobe_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    category: Mapped[str] = mapped_column(String(20), nullable=False)
    kind: Mapped[str] = mapped_column(String(10), nullable=False)       # top | bottom | one_piece | layer | footwear | accessory
    style: Mapped[str] = mapped_column(String(10), nullable=False)      # casual | formal | ethnic | festive | sports | party
    pattern: Mapped[str] = mapped_column(String(12), default="solid", nullable=False)
    colors: Mapped[list | None] = mapped_column(JSON)                   # [{name, hex, share}]
    image: Mapped[str | None] = mapped_column(String(80))               # file in media/wardrobe
    anchors: Mapped[dict | None] = mapped_column(JSON)                  # for the Trial Room (tops)
    auto_tags: Mapped[dict | None] = mapped_column(JSON)                # what the tagger said, to measure edits
    wear_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_worn_at: Mapped[datetime | None] = mapped_column(DateTime)

    def to_public(self) -> dict:
        return {
            "id": self.id, "name": self.name, "category": self.category, "kind": self.kind, "style": self.style,
            "pattern": self.pattern, "colors": self.colors or [],
            "image": f"/api/v1/wardrobe/items/{self.id}/image" if self.image else None,
            "anchors": self.anchors, "wearCount": self.wear_count,
            "lastWornAt": self.last_worn_at.date().isoformat() if self.last_worn_at else None,
            "autoTags": self.auto_tags, "createdAt": self.created_at.isoformat() + "Z",
        }

    def plan_dict(self) -> dict:
        return {"id": self.id, "category": self.category, "kind": self.kind, "style": self.style,
                "pattern": self.pattern, "colors": self.colors or [], "lastWornAt": self.last_worn_at,
                "wearCount": self.wear_count}


class WearLog(Base):
    """An outfit the user wore on a day, so the planner doesn't repeat it for the same crowd."""
    __tablename__ = "wear_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    occasion_id: Mapped[int | None] = mapped_column(ForeignKey("occasions.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(String(12), nullable=False)
    item_ids: Mapped[list] = mapped_column(JSON, nullable=False)
    worn_on: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class Occasion(TimestampMixin, Base):
    """An event on the user's calendar: a wedding, office day, temple visit or a trip."""
    __tablename__ = "occasions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(80), nullable=False)
    kind: Mapped[str] = mapped_column(String(12), nullable=False)
    starts_on: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    ends_on: Mapped[datetime | None] = mapped_column(DateTime)          # trips span days
    theme: Mapped[list | None] = mapped_column(JSON)                    # colour names
    avoid: Mapped[list | None] = mapped_column(JSON)                    # colour names
    days: Mapped[dict | None] = mapped_column(JSON)                     # trip: {"2026-12-05": "wedding"}
    plan: Mapped[dict | None] = mapped_column(JSON)                     # {"2026-12-05": [item ids]}
    notes: Mapped[str | None] = mapped_column(String(300))


class FamilyBoard(TimestampMixin, Base):
    """A shared board for one event. Anyone with the link can see it and vote; signed-in
    family members add looks from their own wardrobe."""
    __tablename__ = "family_boards"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    token: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(80), nullable=False)
    kind: Mapped[str] = mapped_column(String(12), nullable=False)
    event_on: Mapped[datetime | None] = mapped_column(DateTime)
    theme: Mapped[list | None] = mapped_column(JSON)
    closed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class BoardEntry(Base):
    """One look on a board: a family member's name and the wardrobe pieces of the person who added it."""
    __tablename__ = "board_entries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    board_id: Mapped[int] = mapped_column(ForeignKey("family_boards.id", ondelete="CASCADE"), index=True, nullable=False)
    added_by: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    member: Mapped[str] = mapped_column(String(40), nullable=False)
    item_ids: Mapped[list] = mapped_column(JSON, nullable=False)
    # Phase 6: a saved Complete Look (its photo, makeup and hair) can be added instead of, or with, pieces
    look_id: Mapped[int | None] = mapped_column(ForeignKey("saved_looks.id", ondelete="CASCADE"), index=True)
    note: Mapped[str | None] = mapped_column(String(140))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class BoardVote(Base):
    """One voter's pick for one family member's look (a new pick for the same member replaces it)."""
    __tablename__ = "board_votes"
    __table_args__ = (UniqueConstraint("board_id", "member", "voter_key", name="uq_board_vote"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    board_id: Mapped[int] = mapped_column(ForeignKey("family_boards.id", ondelete="CASCADE"), index=True, nullable=False)
    entry_id: Mapped[int] = mapped_column(ForeignKey("board_entries.id", ondelete="CASCADE"), index=True, nullable=False)
    member: Mapped[str] = mapped_column(String(40), nullable=False)
    voter_key: Mapped[str] = mapped_column(String(64), nullable=False)   # sha256 of the voter's cookie or user id
    voter_name: Mapped[str] = mapped_column(String(40), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class StyleProfile(Base):
    """Phase 6: what suits the user. Only results are kept (never the face photo)."""
    __tablename__ = "style_profiles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    tone: Mapped[int] = mapped_column(Integer, nullable=False)                 # Monk Skin Tone 1..10, confirmed by the user
    tone_estimate: Mapped[int | None] = mapped_column(Integer)                 # what the photo suggested, to measure edits
    undertone: Mapped[str] = mapped_column(String(8), nullable=False)          # warm | neutral | cool
    answers: Mapped[dict | None] = mapped_column(JSON)                         # the undertone quiz answers
    face_shape: Mapped[str | None] = mapped_column(String(10))
    ratios: Mapped[dict | None] = mapped_column(JSON)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)


class SavedLook(TimestampMixin, Base):
    """Phase 6: a Complete Look the user saved: outfit pieces, accessories, hair colour and makeup,
    with the photo the user chose to save from the Trial Room."""
    __tablename__ = "saved_looks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    occasion: Mapped[str | None] = mapped_column(String(12))
    item_ids: Mapped[list] = mapped_column(JSON, nullable=False)          # wardrobe pieces
    accessories: Mapped[list] = mapped_column(JSON, nullable=False)       # [{id, name, kind}]
    hair: Mapped[dict | None] = mapped_column(JSON)                       # {shade, hex, style, strength}
    makeup: Mapped[dict | None] = mapped_column(JSON)                     # {lipstick, finish, kajal, liner, shadow, blush, bindi}
    photo: Mapped[str | None] = mapped_column(String(80))                 # file in media/looks


# ---------------------------------------------------------------- Phase 7: Design Studio

class Design(TimestampMixin, Base):
    """A garment designed in the Design Studio. `params` is body-independent (see design_spec),
    so the same design fits whoever makes it. Private until published to the Trend Board."""
    __tablename__ = "designs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    params: Mapped[dict] = mapped_column(JSON, nullable=False)
    thumb: Mapped[str | None] = mapped_column(String(80))                       # front-view PNG in media/designs
    published_at: Mapped[datetime | None] = mapped_column(DateTime, index=True)
    remix_of: Mapped[int | None] = mapped_column(ForeignKey("designs.id", ondelete="SET NULL"), index=True)
    hidden: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)  # hidden after enough reports
    bought: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)  # a Creator Shop copy: can't be published


class DesignVote(Base):
    """One signed-in user's vote for a published design."""
    __tablename__ = "design_votes"
    __table_args__ = (UniqueConstraint("design_id", "user_id", name="uq_design_vote"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    design_id: Mapped[int] = mapped_column(ForeignKey("designs.id", ondelete="CASCADE"), index=True, nullable=False)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True, nullable=False)


class DesignReport(Base):
    """A report that a published design is inappropriate. Three different people hide it."""
    __tablename__ = "design_reports"
    __table_args__ = (UniqueConstraint("design_id", "user_id", name="uq_design_report"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    design_id: Mapped[int] = mapped_column(ForeignKey("designs.id", ondelete="CASCADE"), index=True, nullable=False)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    reason: Mapped[str] = mapped_column(String(20), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


# ---------------------------------------------------------------- Phase 8: Tailor & Maker Network

class Pincode(Base):
    """India Post pincode directory (data.gov.in, Government Open Data Licence – India), one row
    per pincode: its post-office names and the mean position of its offices. Loaded by
    import_pincodes.py; used to find tailors near a pincode without GPS."""
    __tablename__ = "pincodes"

    pincode: Mapped[str] = mapped_column(String(6), primary_key=True)
    areas: Mapped[list] = mapped_column(JSON, nullable=False)
    district: Mapped[str] = mapped_column(String(60), nullable=False)
    state: Mapped[str] = mapped_column(String(60), nullable=False)
    lat: Mapped[float | None] = mapped_column(Double)   # DOUBLE: MySQL FLOAT comes back with ~6 digits (~10 m)
    lng: Mapped[float | None] = mapped_column(Double)


class Tailor(TimestampMixin, Base):
    """A tailor or boutique on Tailor Connect. Area, services, prices and ratings are public;
    phone and full address are shown only to customers with an accepted order."""
    __tablename__ = "tailors"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    slug: Mapped[str] = mapped_column(String(60), unique=True, index=True, nullable=False)
    about: Mapped[str | None] = mapped_column(String(300))
    phone: Mapped[str] = mapped_column(String(20), nullable=False)
    address: Mapped[str] = mapped_column(String(200), nullable=False)
    area: Mapped[str] = mapped_column(String(80), nullable=False)
    city: Mapped[str] = mapped_column(String(60), nullable=False)
    pincode: Mapped[str] = mapped_column(String(6), index=True, nullable=False)
    lat: Mapped[float] = mapped_column(Double, nullable=False)   # see Pincode.lat
    lng: Mapped[float] = mapped_column(Double, nullable=False)
    services: Mapped[dict] = mapped_column(JSON, nullable=False)          # service key -> starting price (₹)
    turnaround_days: Mapped[int] = mapped_column(Integer, default=7, nullable=False)
    home_visit: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    women_run: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    languages: Mapped[list] = mapped_column(JSON, nullable=False)
    accepting: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    hidden_at: Mapped[datetime | None] = mapped_column(DateTime)      # hidden by moderation (Phase 11)


class TailorOrder(TimestampMixin, Base):
    """An alteration or a stitching order. The customer's measurements are copied in at booking
    (with consent), shown to the tailor only while the order is open, and wiped when it closes."""
    __tablename__ = "tailor_orders"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String(10), unique=True, index=True, nullable=False)
    customer_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    tailor_id: Mapped[int] = mapped_column(ForeignKey("tailors.id", ondelete="CASCADE"), index=True, nullable=False)
    kind: Mapped[str] = mapped_column(String(12), nullable=False)          # alteration | stitching
    service: Mapped[str] = mapped_column(String(20), nullable=False)       # alteration | kurta | blouse | ...
    design_id: Mapped[int | None] = mapped_column(ForeignKey("designs.id", ondelete="SET NULL"))
    design_name: Mapped[str | None] = mapped_column(String(60))
    design_params: Mapped[dict | None] = mapped_column(JSON)               # snapshot at booking
    garment: Mapped[str | None] = mapped_column(String(120))
    work: Mapped[str | None] = mapped_column(String(300))
    notes: Mapped[str | None] = mapped_column(String(500))
    handover: Mapped[str] = mapped_column(String(12), default="drop_off", nullable=False)  # drop_off | home_visit
    measurements: Mapped[dict | None] = mapped_column(JSON)
    measurements_wiped_at: Mapped[datetime | None] = mapped_column(DateTime)
    status: Mapped[str] = mapped_column(String(12), default="requested", index=True, nullable=False)
    quote_inr: Mapped[int | None] = mapped_column(Integer)
    due_date: Mapped[datetime | None] = mapped_column(DateTime)
    rating: Mapped[int | None] = mapped_column(Integer)
    review: Mapped[str | None] = mapped_column(String(300))
    rated_at: Mapped[datetime | None] = mapped_column(DateTime)


class OrderEvent(Base):
    """One step of an order's timeline."""
    __tablename__ = "order_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("tailor_orders.id", ondelete="CASCADE"), index=True, nullable=False)
    status: Mapped[str] = mapped_column(String(12), nullable=False)
    note: Mapped[str | None] = mapped_column(String(300))
    by_tailor: Mapped[bool] = mapped_column(Boolean, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class OrderMessage(Base):
    __tablename__ = "order_messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("tailor_orders.id", ondelete="CASCADE"), index=True, nullable=False)
    sender_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    from_tailor: Mapped[bool] = mapped_column(Boolean, nullable=False)
    body: Mapped[str] = mapped_column(String(1000), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class ProductionRequest(TimestampMixin, Base):
    """Maker Network: a brand asks the designer of a Trend Board design to let them produce it."""
    __tablename__ = "production_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    design_id: Mapped[int] = mapped_column(ForeignKey("designs.id", ondelete="CASCADE"), index=True, nullable=False)
    brand_id: Mapped[int] = mapped_column(ForeignKey("brands.id", ondelete="CASCADE"), index=True, nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    sizes: Mapped[dict] = mapped_column(JSON, nullable=False)              # size label -> pieces
    offer_inr: Mapped[int] = mapped_column(Integer, nullable=False)        # paid to the designer
    message: Mapped[str | None] = mapped_column(String(500))
    status: Mapped[str] = mapped_column(String(10), default="sent", nullable=False)  # sent | accepted | declined | withdrawn
    reply: Mapped[str | None] = mapped_column(String(300))
    responded_at: Mapped[datetime | None] = mapped_column(DateTime)


class CreatorListing(TimestampMixin, Base):
    """Creator Shop: a published design offered as a paid template. Listed designs can't be
    remixed for free; buyers request a copy and pay the designer directly (no checkout in v1)."""
    __tablename__ = "creator_listings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    design_id: Mapped[int] = mapped_column(ForeignKey("designs.id", ondelete="CASCADE"), unique=True, nullable=False)
    price_inr: Mapped[int] = mapped_column(Integer, nullable=False)
    note: Mapped[str | None] = mapped_column(String(200))
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    hidden_at: Mapped[datetime | None] = mapped_column(DateTime)      # hidden by moderation (Phase 11)


class ListingRequest(TimestampMixin, Base):
    __tablename__ = "listing_requests"
    __table_args__ = (UniqueConstraint("listing_id", "buyer_id", name="uq_listing_buyer"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    listing_id: Mapped[int] = mapped_column(ForeignKey("creator_listings.id", ondelete="CASCADE"), index=True, nullable=False)
    buyer_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    message: Mapped[str | None] = mapped_column(String(300))
    status: Mapped[str] = mapped_column(String(16), default="requested", nullable=False)  # requested | awaiting_payment | completed | declined | cancelled
    seller_note: Mapped[str | None] = mapped_column(String(300))
    copy_id: Mapped[int | None] = mapped_column(ForeignKey("designs.id", ondelete="SET NULL"))
    price_inr: Mapped[int] = mapped_column(Integer, nullable=False)        # price when requested


class BulkGroup(TimestampMixin, Base):
    """Bulk Fitting: one link sizes a whole school, hospital or company for one garment."""
    __tablename__ = "bulk_groups"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    organisation: Mapped[str] = mapped_column(String(80), nullable=False)
    code: Mapped[str] = mapped_column(String(12), unique=True, index=True, nullable=False)
    category: Mapped[str] = mapped_column(String(12), nullable=False)
    style: Mapped[str] = mapped_column(String(10), default="regular", nullable=False)
    chart: Mapped[list] = mapped_column(JSON, nullable=False)              # [{label, chest, waist, ...}] garment cm
    chart_source: Mapped[str] = mapped_column(String(10), nullable=False)  # standard | product | custom
    ref_label: Mapped[str | None] = mapped_column(String(40))              # e.g. "Roll number"
    closed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class BulkMember(Base):
    __tablename__ = "bulk_members"
    __table_args__ = (Index("ix_bulk_members_group_ref", "group_id", "ref"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("bulk_groups.id", ondelete="CASCADE"), index=True, nullable=False)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    ref: Mapped[str | None] = mapped_column(String(40))
    body: Mapped[dict] = mapped_column(JSON, nullable=False)
    source: Mapped[str] = mapped_column(String(8), nullable=False)        # profile | typed
    size: Mapped[str] = mapped_column(String(12), nullable=False)
    verdict: Mapped[str] = mapped_column(String(6), nullable=False)
    alteration: Mapped[str | None] = mapped_column(String(300))
    share_measurements: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


# ------------------------------------------------------------------ Phase 9: Fit ID and India Size Report

class FitIdClient(Base):
    """A brand's Fit ID connection (an OAuth 2.0 client). PKCE is always required. Public
    clients (widget, Shopify storefront) have no secret; server clients have one, stored as a
    SHA-256 hash and shown once."""
    __tablename__ = "fitid_clients"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    brand_id: Mapped[int] = mapped_column(ForeignKey("brands.id", ondelete="CASCADE"), index=True, nullable=False)
    client_id: Mapped[str] = mapped_column(String(40), unique=True, index=True, nullable=False)
    secret_hash: Mapped[str | None] = mapped_column(String(64))
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    redirect_uris: Mapped[list] = mapped_column(JSON, nullable=False)    # exact match
    origins: Mapped[list] = mapped_column(JSON, nullable=False)          # store pages allowed to use the popup
    scopes: Mapped[str] = mapped_column(String(80), nullable=False)      # what it may ask for
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime)


class FitIdCode(Base):
    __tablename__ = "fitid_codes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    client_id: Mapped[int] = mapped_column(ForeignKey("fitid_clients.id", ondelete="CASCADE"), nullable=False)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    redirect_uri: Mapped[str] = mapped_column(String(300), nullable=False)
    scope: Mapped[str] = mapped_column(String(80), nullable=False)
    code_challenge: Mapped[str] = mapped_column(String(128), nullable=False)
    code_challenge_method: Mapped[str] = mapped_column(String(10), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class FitIdToken(Base):
    """Access and refresh tokens, stored only as SHA-256 hashes."""
    __tablename__ = "fitid_tokens"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    client_id: Mapped[int] = mapped_column(ForeignKey("fitid_clients.id", ondelete="CASCADE"), index=True, nullable=False)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    access_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    refresh_hash: Mapped[str | None] = mapped_column(String(64), unique=True, index=True)
    scope: Mapped[str] = mapped_column(String(80), nullable=False)
    issued_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    expires_in: Mapped[int] = mapped_column(Integer, nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime)


class FitIdConsent(Base):
    """What a person has allowed a store to see. Withdrawing it revokes every token."""
    __tablename__ = "fitid_consents"
    __table_args__ = (UniqueConstraint("user_id", "client_id", name="uq_fitid_consent"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    client_id: Mapped[int] = mapped_column(ForeignKey("fitid_clients.id", ondelete="CASCADE"), nullable=False)
    scope: Mapped[str] = mapped_column(String(80), nullable=False)
    granted_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime)


class FitIdAccess(Base):
    """Every time a store reads someone's Fit ID: shown to the person in "Who saw my data"."""
    __tablename__ = "fitid_access"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    client_id: Mapped[int] = mapped_column(ForeignKey("fitid_clients.id", ondelete="CASCADE"), nullable=False)
    scope: Mapped[str] = mapped_column(String(20), nullable=False)
    detail: Mapped[str | None] = mapped_column(String(120))
    at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class SizeReportOptIn(Base):
    """Opt-in for the India Size Report. Only people with a row here are counted."""
    __tablename__ = "size_report_optins"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    region: Mapped[str] = mapped_column(String(12), nullable=False)       # south | north | east | west | central | northeast
    sizes_of: Mapped[str] = mapped_column(String(8), nullable=False)      # women | men  (which size charts fit them)
    age_band: Mapped[str | None] = mapped_column(String(8))               # 18-24, 25-34, 35-44, 45-54, 55+
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class SizeReportChart(Base):
    """The privacy budget of a brand's chart report: each distinct size chart analysed in a month
    costs part of it, so a brand can't re-ask by deleting and re-adding products."""
    __tablename__ = "size_report_charts"
    __table_args__ = (UniqueConstraint("brand_id", "period", "chart_hash", name="uq_size_report_chart"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    brand_id: Mapped[int] = mapped_column(ForeignKey("brands.id", ondelete="CASCADE"), index=True, nullable=False)
    period: Mapped[str] = mapped_column(String(7), nullable=False)          # 2026-12
    chart_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


# ---------------------------------------------------------------- Phase 11: Run the business

class Plan(Base):
    """A brand plan. Prices exclude GST and are in paise; FitVerse staff edit them in the admin
    console. A changed price applies to new subscriptions (Razorpay keeps existing ones as they are)."""
    __tablename__ = "plans"

    code: Mapped[str] = mapped_column(String(16), primary_key=True)          # free | starter | growth
    name: Mapped[str] = mapped_column(String(40), nullable=False)
    price_paise: Mapped[int] = mapped_column(Integer, nullable=False)        # per month, before GST
    check_limit: Mapped[int] = mapped_column(Integer, nullable=False)        # size checks per month
    features: Mapped[list] = mapped_column(JSON, nullable=False)             # widget | fitid | insights | size_report | plugins
    sort: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Razorpay plan ids by charged amount: a new price (or GST setting) makes a new Razorpay plan.
    razorpay_plans: Mapped[dict | None] = mapped_column(JSON)


class Subscription(TimestampMixin, Base):
    """A brand's plan and its Razorpay subscription. One per brand, made on first use with a
    14-day trial counted from the brand's creation."""
    __tablename__ = "subscriptions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    brand_id: Mapped[int] = mapped_column(ForeignKey("brands.id", ondelete="CASCADE"), unique=True, nullable=False)
    plan_code: Mapped[str] = mapped_column(String(16), default="free", nullable=False)   # the paid plan chosen
    status: Mapped[str] = mapped_column(String(12), default="none", nullable=False)
    # none | pending (payment page not finished) | authorized (payment set up, first charge when the
    # trial ends) | active | past_due (a payment failed; Razorpay retries) | cancelled
    trial_ends_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    current_start: Mapped[datetime | None] = mapped_column(DateTime)
    current_end: Mapped[datetime | None] = mapped_column(DateTime)
    price_paise: Mapped[int | None] = mapped_column(Integer)          # before GST, at subscribe time
    amount_paise: Mapped[int | None] = mapped_column(Integer)         # charged each month (with GST)
    razorpay_subscription_id: Mapped[str | None] = mapped_column(String(40), unique=True)
    payment_url: Mapped[str | None] = mapped_column(String(300))
    scheduled_plan: Mapped[str | None] = mapped_column(String(16))   # plan change waiting for the next cycle
    cancel_at_period_end: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Free time given by staff ("credit"): the plan below without charge until this date.
    comp_until: Mapped[datetime | None] = mapped_column(DateTime)
    comp_plan: Mapped[str | None] = mapped_column(String(16))
    limit_emailed_for: Mapped[str | None] = mapped_column(String(20))   # usage period already warned about


class Invoice(Base):
    """A GST invoice for one payment. Numbers run without gaps per financial year (FV/26-27/00001),
    and the seller and buyer details are copied in, so later edits never change an issued invoice."""
    __tablename__ = "invoices"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    number: Mapped[str] = mapped_column(String(16), unique=True, nullable=False)
    brand_id: Mapped[int | None] = mapped_column(ForeignKey("brands.id", ondelete="SET NULL"), index=True)
    plan_code: Mapped[str] = mapped_column(String(16), nullable=False)
    description: Mapped[str] = mapped_column(String(120), nullable=False)
    period_start: Mapped[datetime | None] = mapped_column(DateTime)
    period_end: Mapped[datetime | None] = mapped_column(DateTime)
    taxable_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    cgst_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    sgst_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    igst_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    gst_rate: Mapped[float] = mapped_column(Double, default=0, nullable=False)
    sac: Mapped[str | None] = mapped_column(String(8))
    place_of_supply: Mapped[str | None] = mapped_column(String(2))
    seller: Mapped[dict] = mapped_column(JSON, nullable=False)
    buyer: Mapped[dict] = mapped_column(JSON, nullable=False)
    razorpay_payment_id: Mapped[str | None] = mapped_column(String(40), unique=True)
    issued_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True, nullable=False)


class InvoiceCounter(Base):
    """The last invoice number used in each financial year (locked while a number is taken)."""
    __tablename__ = "invoice_counters"

    fy: Mapped[str] = mapped_column(String(5), primary_key=True)            # 26-27
    last: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class BillingEvent(Base):
    """Every Razorpay webhook received, once (Razorpay retries; the event id makes a retry harmless)."""
    __tablename__ = "billing_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    event_id: Mapped[str] = mapped_column(String(60), unique=True, nullable=False)
    kind: Mapped[str] = mapped_column(String(40), index=True, nullable=False)
    brand_id: Mapped[int | None] = mapped_column(ForeignKey("brands.id", ondelete="SET NULL"), index=True)
    subscription_ref: Mapped[str | None] = mapped_column(String(40))
    payment_ref: Mapped[str | None] = mapped_column(String(40))
    amount_paise: Mapped[int | None] = mapped_column(Integer)
    received_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True, nullable=False)


class AdminAction(Base):
    """Audit log: everything FitVerse staff look at or change in the admin console."""
    __tablename__ = "admin_actions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    admin_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    admin_email: Mapped[str] = mapped_column(String(254), nullable=False)    # kept if the admin account goes
    action: Mapped[str] = mapped_column(String(40), nullable=False)
    target: Mapped[str | None] = mapped_column(String(60))                  # e.g. brand:12, user:40, design:7
    detail: Mapped[str | None] = mapped_column(String(300))
    at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True, nullable=False)


class DemoRequest(Base):
    """A "Book a demo" request from the For brands page. Followed up by FitVerse staff in the admin
    console. Personal data of a business contact: deleted 12 months after it is closed."""
    __tablename__ = "demo_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    email: Mapped[str] = mapped_column(String(254), nullable=False)
    phone: Mapped[str | None] = mapped_column(String(20))
    company: Mapped[str] = mapped_column(String(80), nullable=False)
    city: Mapped[str | None] = mapped_column(String(60))
    website: Mapped[str | None] = mapped_column(String(200))
    catalogue: Mapped[str | None] = mapped_column(String(12))        # how many products: <50 | 50-500 | 500+
    sells: Mapped[str | None] = mapped_column(String(12))            # online | shop | both
    message: Mapped[str | None] = mapped_column(String(600))
    ref: Mapped[str | None] = mapped_column(String(12))              # referral code on the link, if any
    status: Mapped[str] = mapped_column(String(10), default="new", nullable=False)   # new | contacted | won | lost
    note: Mapped[str | None] = mapped_column(String(300))            # staff note
    handled_by: Mapped[str | None] = mapped_column(String(254))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True, nullable=False)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime)


class ReferralReward(Base):
    """One month free for a brand whose referral paid for the first time. Not paying yet: given at once
    as free Growth time. Paying: owed, and staff refund one month in Razorpay, then mark it done."""
    __tablename__ = "referral_rewards"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    referrer_id: Mapped[int | None] = mapped_column(ForeignKey("brands.id", ondelete="CASCADE"), index=True)
    referred_id: Mapped[int | None] = mapped_column(ForeignKey("brands.id", ondelete="SET NULL"), unique=True)
    referred_name: Mapped[str] = mapped_column(String(80), nullable=False)    # kept if that brand goes
    kind: Mapped[str] = mapped_column(String(10), nullable=False)             # free_time | refund
    days: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True, nullable=False)
    settled_at: Mapped[datetime | None] = mapped_column(DateTime)             # refund done (free_time: = created)
    settled_by: Mapped[str | None] = mapped_column(String(254))


class Sale(Base):
    """One line of a shop order, reported by the shop (API, WooCommerce plugin or a CSV export), so a
    brand can see what shoppers who checked their size bought and returned. No customer details:
    only the shop's order number, product, size, quantity and price. checked_size is the size the
    shopper's FitVerse check suggested for this product on the shop's own site, if they checked."""
    __tablename__ = "sales"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    brand_id: Mapped[int] = mapped_column(ForeignKey("brands.id", ondelete="CASCADE"), nullable=False)
    order_ref: Mapped[str] = mapped_column(String(64), nullable=False)
    line: Mapped[int] = mapped_column(Integer, nullable=False)
    product_id: Mapped[int | None] = mapped_column(ForeignKey("products.id", ondelete="SET NULL"), index=True)
    sku: Mapped[str] = mapped_column(String(64), nullable=False)
    size_label: Mapped[str] = mapped_column(String(12), nullable=False)
    qty: Mapped[int] = mapped_column(Integer, nullable=False)
    amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)          # the line's total
    checked_size: Mapped[str | None] = mapped_column(String(12))
    returned_qty: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    returned_at: Mapped[datetime | None] = mapped_column(DateTime)
    return_fit: Mapped[str | None] = mapped_column(String(6))                   # small | large | short | long | other
    source: Mapped[str] = mapped_column(String(12), nullable=False)             # api | woocommerce | csv
    ordered_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    __table_args__ = (UniqueConstraint("brand_id", "order_ref", "line", name="uq_sales_order_line"),
                      Index("ix_sales_brand_ordered", "brand_id", "ordered_at"))


class ResultsEmail(Base):
    """The monthly results email went to this brand for this month (so a re-run never sends twice)."""
    __tablename__ = "results_emails"
    __table_args__ = (UniqueConstraint("brand_id", "month", name="uq_results_email_month"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    brand_id: Mapped[int] = mapped_column(ForeignKey("brands.id", ondelete="CASCADE"), nullable=False)
    month: Mapped[str] = mapped_column(String(7), nullable=False)               # YYYY-MM
    sent_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


# ---------------------------------------------------------------- Phase 14: Size advice learns

class FitAdjustment(Base):
    """What FitVerse learned from a brand's returns: its garments in this category (or this one
    product) fit about delta_cm bigger (+) or smaller (-) than the size chart says, in the round
    zones (chest, waist, hip) or the lengths (sleeve, inseam). Rows are history: the one with
    valid_to empty is current, so each order can be judged against the advice its shopper saw."""
    __tablename__ = "fit_adjustments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    brand_id: Mapped[int] = mapped_column(ForeignKey("brands.id", ondelete="CASCADE"), nullable=False)
    category: Mapped[str] = mapped_column(String(20), nullable=False)
    product_id: Mapped[int | None] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"))
    zones: Mapped[str] = mapped_column(String(6), nullable=False)               # round | length
    delta_cm: Mapped[float] = mapped_column(Float, nullable=False)              # applied (0 = watching only)
    estimate_cm: Mapped[float] = mapped_column(Float, nullable=False)
    low_cm: Mapped[float] = mapped_column(Float, nullable=False)                # 95% range
    high_cm: Mapped[float] = mapped_column(Float, nullable=False)
    items: Mapped[int] = mapped_column(Integer, nullable=False)                 # sized items it was learned from
    smaller: Mapped[int] = mapped_column(Integer, nullable=False)               # returned as too small / too short
    bigger: Mapped[int] = mapped_column(Integer, nullable=False)                # too big / too long
    valid_from: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    valid_to: Mapped[datetime | None] = mapped_column(DateTime)

    __table_args__ = (Index("ix_fit_adj_brand_cat", "brand_id", "category", "valid_to"),)


class FitOptOut(Base):
    """The brand said: don't adjust advice for this category (or this one product)."""
    __tablename__ = "fit_optouts"
    __table_args__ = (UniqueConstraint("brand_id", "category", "product_key", "zones", name="uq_fit_optout"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    brand_id: Mapped[int] = mapped_column(ForeignKey("brands.id", ondelete="CASCADE"), nullable=False)
    category: Mapped[str] = mapped_column(String(20), nullable=False)
    product_key: Mapped[int] = mapped_column(Integer, default=0, nullable=False)  # product id, 0 = the whole category
    zones: Mapped[str] = mapped_column(String(6), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class WornSize(Base):
    """A size the shopper wears in a brand (or in standard sizes when brand_id is empty), and how it
    fits. Used for their own Size Translator answers, and, counted across many shoppers, to learn
    how one brand's sizes compare with another's. Deleted with the account."""
    __tablename__ = "worn_sizes"
    __table_args__ = (UniqueConstraint("user_id", "brand_key", "category", name="uq_worn_size"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    brand_id: Mapped[int | None] = mapped_column(ForeignKey("brands.id", ondelete="CASCADE"), index=True)
    brand_key: Mapped[int] = mapped_column(Integer, default=0, nullable=False)    # brand id, 0 = standard sizes, -n = published chart n
    category: Mapped[str] = mapped_column(String(20), nullable=False)
    size_label: Mapped[str] = mapped_column(String(12), nullable=False)
    fit: Mapped[str] = mapped_column(String(6), default="good", nullable=False)  # good | small | large
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)


class ChartBrand(TimestampMixin, Base):
    """A brand that isn't on FitVerse, whose published size charts staff have copied by hand from the
    brand's own website (Phase 17). Not a FitVerse customer: no owner, no products, no billing."""
    __tablename__ = "chart_brands"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    slug: Mapped[str] = mapped_column(String(60), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    website: Mapped[str | None] = mapped_column(String(200))


class PublishedChart(TimestampMixin, Base):
    """One size chart a brand publishes, copied by hand: what was printed (rows, unit, body or garment
    measurements), where it came from and when, and what shoppers' reports taught about how it fits.
    Only 'live' charts are shown to shoppers."""
    __tablename__ = "published_charts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    brand_id: Mapped[int] = mapped_column(ForeignKey("chart_brands.id", ondelete="CASCADE"), index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(80), nullable=False)             # as shoppers see it: "Women's kurtas"
    category: Mapped[str] = mapped_column(String(20), nullable=False)          # the Fit Check category it's sized as
    audience: Mapped[str] = mapped_column(String(6), default="all", nullable=False)   # women | men | all
    measure: Mapped[str] = mapped_column(String(7), nullable=False)            # body | garment
    unit: Mapped[str] = mapped_column(String(2), nullable=False)               # cm | in, as printed
    flat: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0", nullable=False)  # garment widths measured flat (half round)
    rows: Mapped[list] = mapped_column(JSON, nullable=False)                   # [{"label": "M", "chest": "34-35", ...}] exactly as printed
    sizes: Mapped[list] = mapped_column(JSON, nullable=False)                  # [{"label": "M", "chest": 87.6, ...}] cm, middle of each range
    fit_note: Mapped[str | None] = mapped_column(String(300))
    source_url: Mapped[str] = mapped_column(String(300), nullable=False)
    copied_on: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    entered_by: Mapped[str] = mapped_column(String(254), nullable=False)
    status: Mapped[str] = mapped_column(String(5), default="draft", nullable=False)  # draft | live
    # learned from shoppers who have a Body Scan and said how a size fits them (round zones, cm)
    learned_cm: Mapped[float] = mapped_column(Float, default=0.0, server_default="0", nullable=False)
    learned_estimate: Mapped[float | None] = mapped_column(Float)
    learned_low: Mapped[float | None] = mapped_column(Float)
    learned_high: Mapped[float | None] = mapped_column(Float)
    learned_reports: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    learned_at: Mapped[datetime | None] = mapped_column(DateTime)


class WordingSuggestion(Base):
    """A reviewer's suggested wording for one line of the app in one language (Phase 18). A line is
    "key~hash of its English text", so a suggestion stops applying by itself if the English changes."""
    __tablename__ = "wording_suggestions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    lang: Mapped[str] = mapped_column(String(2), index=True, nullable=False)
    line_id: Mapped[str] = mapped_column(String(120), nullable=False)
    key: Mapped[str] = mapped_column(String(100), nullable=False)
    english: Mapped[str] = mapped_column(Text, nullable=False)
    before: Mapped[str] = mapped_column(Text, nullable=False)                # what the reviewer saw
    text: Mapped[str] = mapped_column(Text, nullable=False)                  # what they suggest
    note: Mapped[str | None] = mapped_column(String(300))
    page: Mapped[str | None] = mapped_column(String(200))                   # where they saw it (path only)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    status: Mapped[str] = mapped_column(String(9), default="pending", index=True, nullable=False)  # pending | approved | rejected | withdrawn
    decided_by: Mapped[str | None] = mapped_column(String(254))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime)
    reason: Mapped[str | None] = mapped_column(String(300))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class WordingLine(Base):
    """Approved wording that replaces the built-in text of one line in one language, for everyone."""
    __tablename__ = "wording_lines"
    __table_args__ = (UniqueConstraint("lang", "line_id", name="uq_wording_line"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    lang: Mapped[str] = mapped_column(String(2), index=True, nullable=False)
    line_id: Mapped[str] = mapped_column(String(120), nullable=False)
    key: Mapped[str] = mapped_column(String(100), nullable=False)
    english: Mapped[str] = mapped_column(Text, nullable=False)
    before: Mapped[str] = mapped_column(Text, nullable=False)                # the built-in text it replaces
    text: Mapped[str] = mapped_column(Text, nullable=False)
    suggestion_id: Mapped[int | None] = mapped_column(ForeignKey("wording_suggestions.id", ondelete="SET NULL"))
    approved_by: Mapped[str] = mapped_column(String(254), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)


class ShopifyConnection(Base):
    """A brand's Shopify shop, connected so FitVerse can read its orders, refunds and returns
    (Phase 20). Tokens are kept encrypted; Shopify's offline tokens expire and are refreshed."""
    __tablename__ = "shopify_connections"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    brand_id: Mapped[int] = mapped_column(ForeignKey("brands.id", ondelete="CASCADE"), unique=True, nullable=False)
    shop: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)          # name.myshopify.com
    scopes: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    token_enc: Mapped[str | None] = mapped_column(Text)
    token_expires_at: Mapped[datetime | None] = mapped_column(DateTime)
    refresh_enc: Mapped[str | None] = mapped_column(Text)
    refresh_expires_at: Mapped[datetime | None] = mapped_column(DateTime)
    status: Mapped[str] = mapped_column(String(12), default="active", nullable=False)    # active | uninstalled
    connected_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    last_event_at: Mapped[datetime | None] = mapped_column(DateTime)
    last_sync_at: Mapped[datetime | None] = mapped_column(DateTime)
    orders_seen: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_error: Mapped[str | None] = mapped_column(String(300))


class ShopifyOrder(Base):
    """Shopify's order id -> the order number FitVerse keeps sales under ("#1001"). No customer details."""
    __tablename__ = "shopify_orders"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    brand_id: Mapped[int] = mapped_column(ForeignKey("brands.id", ondelete="CASCADE"), nullable=False)
    order_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    name: Mapped[str] = mapped_column(String(64), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    __table_args__ = (UniqueConstraint("brand_id", "order_id", name="uq_shopify_order"),)


class ShopifyEvent(Base):
    """Webhook deliveries already handled: Shopify retries with the same webhook id."""
    __tablename__ = "shopify_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    webhook_id: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    topic: Mapped[str] = mapped_column(String(40), nullable=False)
    shop: Mapped[str] = mapped_column(String(120), nullable=False)
    received_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True, nullable=False)


class ShopFeed(Base):
    """A shop's server sending orders with its secret key (Phase 24): when it last did, from which
    plugin version and site, and the last thing that went wrong, so the brand can see the feed works.
    Nothing about customers."""
    __tablename__ = "shop_feeds"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    brand_id: Mapped[int] = mapped_column(ForeignKey("brands.id", ondelete="CASCADE"), nullable=False)
    source: Mapped[str] = mapped_column(String(20), nullable=False)                 # woocommerce | api
    version: Mapped[str | None] = mapped_column(String(20))                        # plugin version, from its User-Agent
    site: Mapped[str | None] = mapped_column(String(120))                          # the shop's address, as the plugin says
    key_mode: Mapped[str | None] = mapped_column(String(4))                        # test | live
    first_seen_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    last_ok_at: Mapped[datetime | None] = mapped_column(DateTime)
    last_order_at: Mapped[datetime | None] = mapped_column(DateTime)
    last_order_ref: Mapped[str | None] = mapped_column(String(64))
    last_check_at: Mapped[datetime | None] = mapped_column(DateTime)                # "Check connection" pressed
    messages: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    errors: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_error: Mapped[str | None] = mapped_column(String(300))
    last_error_at: Mapped[datetime | None] = mapped_column(DateTime)

    __table_args__ = (UniqueConstraint("brand_id", "source", name="uq_shop_feed"),)


class PlaceProduct(TimestampMixin, Base):
    """A furniture, electronics, appliance or decor product that shoppers place in their room at true size.
    The 3D model stays a draft until the brand approves it; shoppers only ever see approved models."""
    __tablename__ = "place_products"
    __table_args__ = (UniqueConstraint("brand_id", "sku", name="uq_place_brand_sku"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    brand_id: Mapped[int] = mapped_column(ForeignKey("brands.id", ondelete="CASCADE"), index=True, nullable=False)
    sku: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)          # sofa, tv, fridge, lamp, ...
    mount: Mapped[str] = mapped_column(String(8), nullable=False)          # floor | wall | table
    width_cm: Mapped[float] = mapped_column(Float, nullable=False)
    depth_cm: Mapped[float] = mapped_column(Float, nullable=False)
    height_cm: Mapped[float] = mapped_column(Float, nullable=False)
    price_inr: Mapped[int | None] = mapped_column(Integer)
    screen_inches: Mapped[float | None] = mapped_column(Float)              # TVs and monitors
    model_file: Mapped[str | None] = mapped_column(String(64))
    model_bytes: Mapped[int | None] = mapped_column(Integer)
    ar_file: Mapped[str | None] = mapped_column(String(64))                 # plain copy for Scene Viewer / Quick Look
    model_check: Mapped[dict | None] = mapped_column(JSON)                  # measured size, scale, proportion gap
    photo: Mapped[str | None] = mapped_column(String(64))
    parts: Mapped[list | None] = mapped_column(JSON)                        # doors, drawers, screen, lamp ...
    hotspots: Mapped[list | None] = mapped_column(JSON)
    variants: Mapped[list | None] = mapped_column(JSON)
    specs: Mapped[list | None] = mapped_column(JSON)
    status: Mapped[str] = mapped_column(String(10), default="draft", nullable=False)   # draft | live
    approved_at: Mapped[datetime | None] = mapped_column(DateTime)


class PlaceRoom(TimestampMixin, Base):
    """A saved room arrangement, opened by anyone with its link (positions only, no photos)."""
    __tablename__ = "place_rooms"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    share_id: Mapped[str] = mapped_column(String(16), unique=True, nullable=False)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    room: Mapped[dict] = mapped_column(JSON, nullable=False)                # width, length, height in cm
    items: Mapped[list] = mapped_column(JSON, nullable=False)
    edit_hash: Mapped[str] = mapped_column(String(64), nullable=False)      # sha256 of the edit key given once


# ------------------------------------------------------------------ Phase 27: launch hardening

class Job(Base):
    """Background work that must not be lost: emails to brands, and later other jobs. Retried with
    growing waits; after max_attempts it becomes a dead letter that staff can retry from the admin
    console. A finished job's payload is wiped (it may hold an email body) and the row deleted after 7 days."""
    __tablename__ = "jobs"
    __table_args__ = (Index("ix_jobs_due", "status", "run_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[str] = mapped_column(String(30), nullable=False)
    payload: Mapped[dict | None] = mapped_column(JSON)
    status: Mapped[str] = mapped_column(String(10), default="queued", nullable=False)   # queued | running | done | dead
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_attempts: Mapped[int] = mapped_column(Integer, default=6, nullable=False)
    run_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    started_at: Mapped[datetime | None] = mapped_column(DateTime)
    last_error: Mapped[str | None] = mapped_column(String(300))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    done_at: Mapped[datetime | None] = mapped_column(DateTime)


class UsageDaily(Base):
    """Anonymous counts per day (no user): AI try-ons sent to the GPU, live try-ons, AR placements.
    brand_id 0 = not on a brand's page. For the admin cost report (GPU cost per try-on vs revenue)."""
    __tablename__ = "usage_daily"
    __table_args__ = (UniqueConstraint("day", "brand_id", "kind", name="uq_usage_day"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    day: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    brand_id: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)       # ai_tryon | ai_tryon_failed
    count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class QaRelease(Base):
    """A release candidate in the Realism QA checklist: every sample must pass before it ships."""
    __tablename__ = "qa_releases"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(40), nullable=False)
    created_by: Mapped[str] = mapped_column(String(254), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    signed_off_by: Mapped[str | None] = mapped_column(String(254))
    signed_off_at: Mapped[datetime | None] = mapped_column(DateTime)


class QaCheck(Base):
    __tablename__ = "qa_checks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    release_id: Mapped[int] = mapped_column(ForeignKey("qa_releases.id", ondelete="CASCADE"), index=True, nullable=False)
    area: Mapped[str] = mapped_column(String(20), nullable=False)       # tryon | sizes | accessories | place | ar
    item: Mapped[str] = mapped_column(String(120), nullable=False)
    how: Mapped[str] = mapped_column(String(300), nullable=False)       # what to open and what "pass" looks like
    link: Mapped[str | None] = mapped_column(String(300))
    status: Mapped[str] = mapped_column(String(6), default="todo", nullable=False)     # todo | pass | fail
    note: Mapped[str | None] = mapped_column(String(300))
    reviewed_by: Mapped[str | None] = mapped_column(String(254))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime)
