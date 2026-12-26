import hashlib

from flask import request
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address

limiter = Limiter(key_func=get_remote_address, default_limits=[])


def shop_key_or_address() -> str:
    """For calls a shop's server makes with its secret key: count per key, not per address. Shops on
    the same shared hosting leave from one address, and one shop's sale shouldn't use up the others'
    allowance (found by eval_phase22). Calls without a key are counted per address as usual."""
    auth = request.headers.get("Authorization", "")
    if auth.startswith("Bearer ") and len(auth) > 12:
        return "key:" + hashlib.sha256(auth[7:].strip().encode()).hexdigest()[:24]
    return get_remote_address()


# A ceiling per address as well, so made-up keys can't get round the limit.
SHOP_ADDRESS_LIMIT = "3000 per minute"
