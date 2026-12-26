"""Razorpay subscriptions over its REST API (no SDK): plans, subscriptions, plan changes,
cancelling, and webhook signatures.

The brand pays on Razorpay's own hosted page (the subscription's short_url), so no Razorpay
script runs on FitVerse and card or UPI details never reach FitVerse's servers.

Without keys in development, `Simulator` stands in: it hands out a local payment page and,
when that page says "paid", sends a correctly signed webhook through the real webhook handler.
It is never used in production.
"""

from __future__ import annotations

import hashlib
import hmac
import itertools
import json
import secrets
import time

import requests
from flask import current_app


class RazorpayError(Exception):
    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.status = status


def sign(body: bytes, secret: str) -> str:
    return hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()


def verify_webhook(body: bytes, signature: str | None, secret: str) -> bool:
    """Razorpay signs the raw request body with the webhook secret (HMAC-SHA256, hex)."""
    if not secret or not signature:
        return False
    return hmac.compare_digest(sign(body, secret), signature.strip())


class Razorpay:
    def __init__(self, key_id: str, key_secret: str, base: str):
        self.auth, self.base = (key_id, key_secret), base.rstrip("/")

    def _call(self, method: str, path: str, body: dict | None = None) -> dict:
        try:
            r = requests.request(method, self.base + path, json=body, auth=self.auth, timeout=20)
        except requests.RequestException:
            raise RazorpayError("Couldn't reach Razorpay. Try again in a minute.")
        if r.status_code >= 400:
            try:
                msg = r.json().get("error", {}).get("description") or "Razorpay refused the request."
            except ValueError:
                msg = "Razorpay refused the request."
            raise RazorpayError(msg, 502 if r.status_code >= 500 else 400)
        return r.json()

    def create_plan(self, name: str, amount_paise: int, description: str) -> str:
        return self._call("POST", "/plans", {"period": "monthly", "interval": 1, "item": {
            "name": name, "amount": amount_paise, "currency": "INR", "description": description}})["id"]

    def create_subscription(self, plan_id: str, notes: dict, start_at: int | None = None) -> dict:
        body = {"plan_id": plan_id, "total_count": 120, "quantity": 1, "customer_notify": 1, "notes": notes}
        if start_at:
            body["start_at"] = start_at          # trial: the first charge happens when the trial ends
        return self._call("POST", "/subscriptions", body)

    def change_plan(self, sub_id: str, plan_id: str) -> dict:
        return self._call("PATCH", f"/subscriptions/{sub_id}",
                          {"plan_id": plan_id, "schedule_change_at": "cycle_end", "customer_notify": 1})

    def cancel(self, sub_id: str, at_cycle_end: bool = True) -> dict:
        return self._call("POST", f"/subscriptions/{sub_id}/cancel", {"cancel_at_cycle_end": 1 if at_cycle_end else 0})


class Simulator(Razorpay):
    """Development only: subscriptions in memory, paid from a local page."""

    _subs: dict[str, dict] = {}
    _ids = itertools.count(1)

    def __init__(self, web_origin: str):
        self.web_origin = web_origin

    def create_plan(self, name, amount_paise, description):
        return f"plan_sim{amount_paise}"

    def create_subscription(self, plan_id, notes, start_at=None):
        sid = f"sub_sim{next(self._ids)}{secrets.token_hex(3)}"
        self._subs[sid] = {"id": sid, "plan_id": plan_id, "notes": notes, "status": "created", "start_at": start_at,
                           "paid": 0}
        return {"id": sid, "status": "created", "short_url": f"{self.web_origin}/dev/razorpay/{sid}"}

    def change_plan(self, sub_id, plan_id):
        self._subs[sub_id]["plan_id"] = plan_id
        return self._subs[sub_id]

    def cancel(self, sub_id, at_cycle_end=True):
        self._subs[sub_id]["status"] = "cancelled"
        return self._subs[sub_id]

    @classmethod
    def webhook_for(cls, sub_id: str, outcome: str) -> tuple[bytes, str]:
        """The webhook Razorpay would send after the simulated payment page: (body, event id)."""
        sub = cls._subs[sub_id]
        now = int(time.time())
        start = max(now, sub.get("start_at") or 0)
        amount = int(sub["plan_id"].removeprefix("plan_sim"))
        entity = {"id": sub_id, "plan_id": sub["plan_id"], "notes": sub["notes"], "status": "active",
                  "current_start": start, "current_end": start + 30 * 86400}
        if outcome == "paid":
            sub["paid"] += 1
            event = "subscription.charged" if sub["paid"] > 1 or not sub.get("start_at") else "subscription.authenticated"
            payload = {"subscription": {"entity": entity}}
            if event == "subscription.charged":
                payload["payment"] = {"entity": {"id": f"pay_sim{secrets.token_hex(6)}", "amount": amount, "status": "captured"}}
        elif outcome == "fail":
            entity["status"] = "pending"
            event, payload = "subscription.pending", {"subscription": {"entity": entity}}
        else:
            entity["status"] = "cancelled"
            event, payload = "subscription.cancelled", {"subscription": {"entity": entity}}
        body = json.dumps({"entity": "event", "event": event, "payload": payload, "created_at": now}).encode()
        return body, f"evt_sim{secrets.token_hex(8)}"


SIM_WEBHOOK_SECRET = "dev-simulator-only"


def client() -> Razorpay | None:
    """The Razorpay client, the development simulator, or None (payments off)."""
    cfg = current_app.config
    if cfg.get("RAZORPAY_KEY_ID") and cfg.get("RAZORPAY_KEY_SECRET"):
        return Razorpay(cfg["RAZORPAY_KEY_ID"], cfg["RAZORPAY_KEY_SECRET"], cfg["RAZORPAY_API"])
    if not cfg.get("PRODUCTION"):
        return Simulator(cfg["WEB_ORIGIN"])
    return None


def webhook_secret() -> str:
    cfg = current_app.config
    if cfg.get("RAZORPAY_KEY_ID"):
        return cfg.get("RAZORPAY_WEBHOOK_SECRET", "")
    return "" if cfg.get("PRODUCTION") else SIM_WEBHOOK_SECRET
