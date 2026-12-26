"""Server-side commands for FitVerse staff. Admin access can only be given from here, never from the web.

    python manage.py admin grant someone@example.com
    python manage.py admin revoke someone@example.com
    python manage.py admin list
    python manage.py results send [--month 2026-11] [--dry-run]   (monthly results email; run daily, sends once)
    python manage.py fit learn                                     (tune size advice from returns and shoppers' reports; run daily)
    python manage.py charts seed                                   (load the hand-copied published size charts; safe to repeat)
    python manage.py reviewer grant someone@example.com --lang ta,hi   (who can suggest wording; also revoke, list)
    python manage.py retention run                                 (expired codes, old tokens, stray files; run daily)
    python manage.py jobs run [--once]                             (send queued emails and other background jobs, with retries)

In Docker:  docker compose exec api python manage.py admin grant someone@example.com
"""

from __future__ import annotations

import argparse
import sys

from sqlalchemy import select


def main(argv: list[str] | None = None, app=None) -> int:
    """app: an existing app (tests). Without one, the app is made from the environment."""
    parser = argparse.ArgumentParser(prog="manage.py", description="FitVerse server commands")
    sub = parser.add_subparsers(dest="group", required=True)
    adm = sub.add_parser("admin", help="who can open the admin console")
    adm.add_argument("action", choices=["grant", "revoke", "list"])
    adm.add_argument("email", nargs="?")
    res = sub.add_parser("results", help="the monthly results email to brands")
    res.add_argument("action", choices=["send"])
    res.add_argument("--month", help="YYYY-MM (default: last month)")
    res.add_argument("--dry-run", action="store_true", help="show who would get it, send nothing")
    fl = sub.add_parser("fit", help="size advice that learns from returns")
    fl.add_argument("action", choices=["learn"])
    ch = sub.add_parser("charts", help="size charts brands publish on their own websites")
    ch.add_argument("action", choices=["seed", "learn"])
    rv = sub.add_parser("reviewer", help="who can suggest wording, and in which languages")
    rv.add_argument("action", choices=["grant", "revoke", "list"])
    rv.add_argument("email", nargs="?")
    rv.add_argument("--lang", help="languages, comma separated: en,ta,hi,te,kn,ml")
    rt = sub.add_parser("retention", help="delete what we no longer need (Privacy Policy section 9)")
    rt.add_argument("action", choices=["run"])
    jb = sub.add_parser("jobs", help="background jobs: emails and other work, retried, dead letters kept")
    jb.add_argument("action", choices=["run", "list", "retry"])
    jb.add_argument("--once", action="store_true", help="run what is due now, then stop")
    jb.add_argument("--id", type=int, help="job id (for retry)")
    args = parser.parse_args(argv)

    from fitverse_api import create_app
    from fitverse_api.db import SessionLocal, utcnow
    from fitverse_api.models import AdminAction, User

    app = app or create_app()
    if args.group == "retention":
        import json

        from fitverse_api.privacy import retention_run
        with app.app_context():
            print(json.dumps(retention_run()))
        return 0
    if args.group == "jobs":
        import json

        from fitverse_api import jobs
        with app.app_context():
            if args.action == "list":
                print(json.dumps(jobs.summary(), indent=2))
            elif args.action == "retry":
                if not args.id:
                    parser.error("give --id")
                print("Queued again." if jobs.retry(args.id) else "No dead job with that id.")
            else:
                print(json.dumps(jobs.run(once=args.once)))
        return 0
    if args.group == "fit":
        import json

        from fitverse_api import brandcharts
        from fitverse_api.fitlearn import learn_all
        with app.app_context():
            print(json.dumps({**learn_all(), "publishedCharts": brandcharts.learn_all()}))
        return 0
    if args.group == "charts":
        import json

        from fitverse_api import brandcharts
        with app.app_context():
            out = brandcharts.seed() if args.action == "seed" else brandcharts.learn_all()
        print(json.dumps(out, indent=2, ensure_ascii=False))
        return 0
    if args.group == "reviewer":
        from fitverse_api.i18n import LANGS
        with app.app_context():
            if args.action == "list":
                rows = SessionLocal.scalars(select(User).where(User.review_langs.is_not(None)).order_by(User.email)).all()
                print("\n".join(f"{u.email}: {u.review_langs}" for u in rows) if rows else "No reviewers yet.")
                return 0
            if not args.email:
                parser.error("give the person's email")
            user = SessionLocal.scalar(select(User).where(User.email == args.email.strip().lower()))
            if user is None:
                print(f"No account for {args.email}. They need to sign up first.")
                return 1
            if args.action == "grant":
                asked = [x.strip() for x in (args.lang or "").split(",") if x.strip()]
                bad = [x for x in asked if x not in LANGS]
                if not asked or bad:
                    parser.error("give --lang, from: " + ",".join(LANGS))
                have = set((user.review_langs or "").split(",")) | set(asked)
                user.review_langs = ",".join(x for x in LANGS if x in have)
            else:
                user.review_langs = None
            SessionLocal.add(AdminAction(admin_id=None, admin_email="server (manage.py)", action=f"reviewer_{args.action}",
                                         target=f"user:{user.id}", detail=f"{user.email}: {user.review_langs or 'none'}"))
            SessionLocal.commit()
            print(f"{user.email} can now suggest wording in: {user.review_langs}" if user.review_langs else f"{user.email} is no longer a reviewer.")
        return 0
    if args.group == "results":
        import json

        from fitverse_api.results import send_monthly
        with app.app_context():
            out = send_monthly(args.month, dry_run=args.dry_run)
        print(json.dumps({**out, "sent": [{"brand": x["brand"], "subject": x["subject"]} for x in out["sent"]]}, indent=2, ensure_ascii=False))
        return 0
    with app.app_context():
        if args.action == "list":
            rows = SessionLocal.scalars(select(User).where(User.is_admin.is_(True)).order_by(User.email)).all()
            print("\n".join(u.email for u in rows) if rows else "No admins yet.")
            return 0
        if not args.email:
            parser.error("give the person's email")
        email = args.email.strip().lower()
        user = SessionLocal.scalar(select(User).where(User.email == email))
        if user is None:
            print(f"No FitVerse account uses {email}. They need to sign up first.", file=sys.stderr)
            return 1
        grant = args.action == "grant"
        if user.is_admin == grant:
            print(f"{email} {'is already' if grant else 'is not'} an admin.")
            return 0
        user.is_admin = grant
        if not grant:
            user.token_version += 1          # sign them out everywhere, so an open console stops working now
        SessionLocal.add(AdminAction(admin_id=None, admin_email="server (manage.py)", action=f"{args.action}_admin",
                                     target=f"user:{user.id}", at=utcnow()))
        SessionLocal.commit()
        print(f"{email} {'can now open' if grant else 'can no longer open'} the admin console.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
