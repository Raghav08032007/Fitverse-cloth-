"""GST for FitVerse's own invoices to brands: state codes, GSTIN checks, the tax split, and
invoice numbers that run without gaps in each financial year.

All money is in paise (whole numbers), so no amount is ever off by a rounding of floats.
Rules used (CGST Act 2017 and Rule 46 of the CGST Rules):
- Same state as the seller: CGST + SGST, half the rate each. Another state: IGST at the full rate.
- An invoice number has at most 16 characters, is unique in its financial year (April to March),
  and runs consecutively.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select, update
from sqlalchemy.exc import OperationalError
from sqlalchemy.dialects.mysql import insert as mysql_insert

from .db import SessionLocal
from .models import InvoiceCounter

# GST state and union territory codes (first two digits of a GSTIN).
STATES: dict[str, str] = {
    "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand",
    "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim",
    "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura",
    "17": "Meghalaya", "18": "Assam", "19": "West Bengal", "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh",
    "23": "Madhya Pradesh", "24": "Gujarat", "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra",
    "29": "Karnataka", "30": "Goa", "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry",
    "35": "Andaman and Nicobar Islands", "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh",
    "97": "Other Territory",
}

_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
IST = timezone(timedelta(hours=5, minutes=30))


def gstin_checksum(first14: str) -> str:
    """The 15th character of a GSTIN (the GSTN's base-36 check digit)."""
    total = 0
    for i, ch in enumerate(first14):
        v = _CHARS.index(ch) * (2 if i % 2 else 1)
        total += v // 36 + v % 36
    return _CHARS[(36 - total % 36) % 36]


def check_gstin(gstin: str) -> str | None:
    """None if the GSTIN is well formed, else what is wrong (in words a shop owner understands)."""
    g = gstin.strip().upper()
    if len(g) != 15 or any(c not in _CHARS for c in g):
        return "A GSTIN has 15 letters and digits."
    if g[:2] not in STATES:
        return "The first two digits must be a state code."
    pan = g[2:12]
    if not (pan[:5].isalpha() and pan[5:9].isdigit() and pan[9].isalpha()):
        return "Characters 3 to 12 must be the business's PAN."
    if g[13] != "Z":
        return "The 14th character of a GSTIN is always Z."
    if gstin_checksum(g[:14]) != g[14]:
        return "This GSTIN has a typing mistake (its check digit doesn't match)."
    return None


def split(taxable_paise: int, rate: float, seller_state: str | None, buyer_state: str | None) -> dict:
    """The tax on an amount before GST. rate 0 (seller not registered) means no GST at all.
    Each half of CGST/SGST is rounded to the paisa on its own, as it is printed on the invoice."""
    if not rate:
        return {"cgst": 0, "sgst": 0, "igst": 0, "total": taxable_paise}
    if seller_state and buyer_state == seller_state:
        half = _round(taxable_paise * rate / 200)
        return {"cgst": half, "sgst": half, "igst": 0, "total": taxable_paise + 2 * half}
    igst = _round(taxable_paise * rate / 100)
    return {"cgst": 0, "sgst": 0, "igst": igst, "total": taxable_paise + igst}


def with_gst(price_paise: int, rate: float) -> int:
    """What a brand pays each month for a plan price. Plan prices are whole rupees, and 9% of a
    whole-rupee amount is a whole number of paise, so CGST+SGST and IGST give the same total
    in every state (the admin console only accepts whole rupees for this reason)."""
    return price_paise + 2 * _round(price_paise * rate / 200) if rate else price_paise


def _round(x: float) -> int:
    """Half up, to the paisa (Python's round() rounds halves to even)."""
    return int(x + 0.5)


def financial_year(at: datetime) -> str:
    """'26-27' for 1 April 2026 to 31 March 2027, in Indian time."""
    ist = (at.replace(tzinfo=timezone.utc) if at.tzinfo is None else at).astimezone(IST)
    start = ist.year if ist.month >= 4 else ist.year - 1
    return f"{start % 100:02d}-{(start + 1) % 100:02d}"


def _ensure_counter(fy: str) -> None:
    """The year's counter row, made in its own short transaction (safe to retry), so taking a
    number below only ever locks one existing row: no deadlocks between two first invoices."""
    engine = SessionLocal.get_bind()
    for attempt in range(5):
        try:
            with engine.begin() as conn:
                conn.execute(mysql_insert(InvoiceCounter).values(fy=fy, last=0).prefix_with("IGNORE"))
            return
        except OperationalError:
            if attempt == 4:
                raise


def next_invoice_number(at: datetime, prefix: str = "FV") -> str:
    """Takes the next number in the year. Must run inside the transaction that saves the invoice:
    the counter row stays locked until the commit, so two payments at once never share a number,
    and a rolled-back invoice gives its number back (no gaps)."""
    fy = financial_year(at)
    if SessionLocal.get(InvoiceCounter, fy) is None:
        _ensure_counter(fy)
    # one statement: lock the row, add one, and remember the new value for this connection
    SessionLocal.execute(update(InvoiceCounter).where(InvoiceCounter.fy == fy)
                         .values(last=func.last_insert_id(InvoiceCounter.last + 1))
                         .execution_options(synchronize_session=False))
    n = int(SessionLocal.scalar(select(func.last_insert_id())))
    number = f"{prefix}/{fy}/{n:05d}"
    assert len(number) <= 16
    return number


def rupees(paise: int) -> str:
    """₹2,358.82 in the Indian digit grouping (1,23,456.78)."""
    neg, paise = paise < 0, abs(paise)
    r, p = divmod(paise, 100)
    s = str(r)
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        s = ",".join(groups) + "," + tail
    return f"{'-' if neg else ''}₹{s}.{p:02d}"
