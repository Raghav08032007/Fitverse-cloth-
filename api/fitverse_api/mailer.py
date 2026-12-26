"""Sending email with Python's own SMTP client: works with any provider (Brevo, Amazon SES,
Zoho, Google Workspace...). Set SMTP_HOST, SMTP_PORT (587 = STARTTLS, 465 = TLS), SMTP_USER,
SMTP_PASSWORD and MAIL_FROM.

Without SMTP_HOST: in tests the message goes to app.extensions["outbox"]; in development it is
logged; in production nothing is sent and an error is logged."""

import smtplib
import ssl
import threading
from email.message import EmailMessage
from email.utils import make_msgid

from flask import current_app


def _message(cfg, to: str, subject: str, text: str, html: str | None) -> EmailMessage:
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = cfg["MAIL_FROM"], to, subject
    msg["Message-ID"] = make_msgid(domain="fitverse.in")
    msg.set_content(text)
    if html:
        msg.add_alternative(html, subtype="html")
    return msg


def _smtp(cfg, msg: EmailMessage) -> None:
    ctx = ssl.create_default_context()
    if cfg["SMTP_PORT"] == 465:
        s = smtplib.SMTP_SSL(cfg["SMTP_HOST"], 465, context=ctx, timeout=20)
    else:
        s = smtplib.SMTP(cfg["SMTP_HOST"], cfg["SMTP_PORT"], timeout=20)
        s.starttls(context=ctx)
    with s:
        if cfg.get("SMTP_USER"):
            s.login(cfg["SMTP_USER"], cfg["SMTP_PASSWORD"])
        s.send_message(msg)


def deliver_now(to: str, subject: str, text: str, html: str | None = None) -> None:
    """Send at once; raises on failure (the job queue retries)."""
    cfg = current_app.config
    _smtp(cfg, _message(cfg, to, subject, text, html))


def send(to: str, subject: str, text: str, html: str | None = None, sensitive: bool = False) -> None:
    """Send an email without making the request wait or fail.

    Ordinary emails go through the job queue (jobs.py): retried for hours if the mail provider is
    down, and a dead letter staff can see if it never goes. sensitive=True (a password-reset link)
    is sent directly in a thread and never written to the database."""
    app = current_app._get_current_object()
    cfg = app.config
    msg = _message(cfg, to, subject, text, html)
    if cfg.get("TESTING") and not cfg.get("MAIL_VIA_JOBS"):
        app.extensions.setdefault("outbox", []).append(msg)
        return
    if not cfg.get("SMTP_HOST") and not cfg.get("MAIL_VIA_JOBS"):
        if cfg.get("PRODUCTION"):
            app.logger.error("Email not sent: SMTP_HOST is not set")
        else:
            app.logger.warning("Email (dev, not sent) to %s: %s\n%s", to, subject, text)
        return
    if not sensitive:
        from .jobs import enqueue
        enqueue("email", {"to": to, "subject": subject, "text": text, "html": html},
                try_now=not cfg.get("TESTING"))
        return

    def deliver():
        try:
            _smtp(cfg, msg)
        except Exception:                              # never fail the request because of email
            app.logger.exception("Email to a user could not be sent")

    # in the background: the answer takes the same time whether or not the account exists
    threading.Thread(target=deliver, daemon=True).start()
