from flask import Flask, jsonify
from pydantic import ValidationError
from werkzeug.exceptions import HTTPException


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, fields: dict | None = None, retry_after: int | None = None):
        super().__init__(message)
        self.status, self.code, self.message, self.fields = status, code, message, fields or {}
        self.retry_after = retry_after


def error_body(code: str, message: str, fields: dict | None = None):
    # Shopper-visible messages come back in the shopper's language when we have them (i18n.py).
    from .i18n import tr
    return {"error": {"code": code, "message": tr(message), "fields": {k: tr(v) for k, v in (fields or {}).items()}}}


# Friendly messages shown in the UI, keyed by pydantic error type.
FRIENDLY = {
    "string_too_short": "This is too short.",
    "string_too_long": "This is too long.",
    "missing": "This field is required.",
    "value_error": None,  # use pydantic's own message (custom validators)
}


def validation_fields(err: ValidationError) -> dict:
    fields = {}
    for e in err.errors():
        key = str(e["loc"][0]) if e["loc"] else "_"
        msg = FRIENDLY.get(e["type"]) or e["msg"].removeprefix("Value error, ")
        if "email" in key and e["type"] != "missing":
            msg = "Enter a valid email address."
        fields.setdefault(key, msg)
    return fields


def register_error_handlers(app: Flask) -> None:
    @app.errorhandler(ApiError)
    def _api_error(e: ApiError):
        resp = jsonify(error_body(e.code, e.message, e.fields))
        if e.retry_after:
            resp.headers["Retry-After"] = str(e.retry_after)
        return resp, e.status

    @app.errorhandler(ValidationError)
    def _validation(e: ValidationError):
        return jsonify(error_body("invalid_input", "Please check the highlighted fields.", validation_fields(e))), 422

    @app.errorhandler(HTTPException)
    def _http(e: HTTPException):
        code = (e.name or "error").lower().replace(" ", "_")
        message = "Too many attempts. Please wait a minute and try again." if e.code == 429 else e.description
        return jsonify(error_body(code, message)), e.code

    @app.errorhandler(Exception)
    def _unhandled(e: Exception):
        # The traceback (code lines only), never request bodies, which may contain body data.
        app.logger.error("Unhandled %s", type(e).__name__, exc_info=e)
        if app.config.get("SENTRY_DSN"):
            # this handler swallows the error, so Sentry would never hear of it otherwise
            import sentry_sdk
            sentry_sdk.capture_exception(e)
        return jsonify(error_body("server_error", "Something went wrong on our side. Please try again.")), 500
