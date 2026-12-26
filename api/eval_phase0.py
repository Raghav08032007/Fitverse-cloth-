"""Phase 0 (Loom) evaluation: accuracy and precision on labelled samples.

Runs against the *test* database. Three decision tasks, each a yes/no the system must get right:
  1. Sign-up validation: accept every valid sign-up, reject every invalid one.
  2. Sign-in: let in correct credentials, refuse wrong ones.
  3. Session guard: protected pages open only with a valid, untampered, current session.
Positive class = "allowed". Precision = of everything allowed, how much should have been.
"""

import random
import string
import sys

sys.path.insert(0, "tests")

from fitverse_api import create_app  # noqa: E402
from fitverse_api.config import TestConfig  # noqa: E402
from fitverse_api.db import Base, SessionLocal  # noqa: E402
from samples import SIGNUP_SAMPLES  # noqa: E402


def score(rows):
    tp = sum(1 for want, got in rows if want and got)
    tn = sum(1 for want, got in rows if not want and not got)
    fp = sum(1 for want, got in rows if not want and got)
    fn = sum(1 for want, got in rows if want and not got)
    n = len(rows)
    return {
        "samples": n, "TP": tp, "TN": tn, "FP": fp, "FN": fn,
        "accuracy": (tp + tn) / n,
        "precision": tp / (tp + fp) if tp + fp else 1.0,
        "recall": tp / (tp + fn) if tp + fn else 1.0,
    }


def main():
    app = create_app(TestConfig)
    engine = app.extensions["engine"]
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    rng = random.Random(2026)
    results = {}

    # 1. Sign-up validation: the hand-labelled set plus 200 generated samples.
    rows = []
    with app.test_client() as c:
        for i, (name, email, pw, accept, ok, _why) in enumerate(SIGNUP_SAMPLES):
            email = email.replace("@", f"+s{i}@", 1) if ok and "@" in email else email
            r = c.post("/api/v1/auth/signup", json={"name": name, "email": email, "password": pw, "acceptPrivacy": accept})
            rows.append((ok, r.status_code == 201))
            c.post("/api/v1/auth/logout")
        for i in range(200):
            good_pw = rng.random() < 0.6
            pw = ("".join(rng.choices(string.ascii_letters, k=rng.randint(4, 12))) + str(rng.randint(0, 99))) if good_pw else rng.choice(
                ["short1", "abcdefghij", "1234567890", "", "a1", "!!!!!!!!"])
            good_email = rng.random() < 0.7
            email = f"gen{i}@example.com" if good_email else rng.choice(["gen", "gen@", "@x.com", "a b@x.com", "x@y"])
            accept = rng.random() < 0.85
            want = len(pw) >= 8 and any(ch.isalpha() for ch in pw) and any(ch.isdigit() for ch in pw) and good_email and accept
            r = c.post("/api/v1/auth/signup", json={"name": f"Sample {i}", "email": email, "password": pw, "acceptPrivacy": accept})
            rows.append((want, r.status_code == 201))
            c.post("/api/v1/auth/logout")
    results["Sign-up validation"] = score(rows)

    # 2. Sign-in: 30 accounts, each tried with the right password and 3 wrong variants.
    rows = []
    with app.test_client() as c:
        for i in range(30):
            pw = f"Fit{i}verse{rng.randint(100, 999)}"
            c.post("/api/v1/auth/signup", json={"name": f"Login {i}", "email": f"login{i}@example.com", "password": pw, "acceptPrivacy": True})
            c.post("/api/v1/auth/logout")
            attempts = [(pw, True), (pw.lower(), False), (pw[:-1], False), (pw + "x", False)]
            for attempt, want in attempts:
                r = c.post("/api/v1/auth/login", json={"email": f"LOGIN{i}@example.com", "password": attempt})
                rows.append((want, r.status_code == 200))
                c.post("/api/v1/auth/logout")
    results["Sign-in"] = score(rows)

    # 3. Session guard: valid, tampered, signed-out, signed-out-everywhere and deleted sessions.
    rows = []
    with app.test_client() as c:
        for i in range(20):
            email = f"guard{i}@example.com"
            c.post("/api/v1/auth/signup", json={"name": "G", "email": email, "password": "Guard2026x", "acceptPrivacy": True})
            token = c.get_cookie("fv_session").value
            rows.append((True, c.get("/api/v1/me").status_code == 200))
            c.set_cookie("fv_session", token[:-3] + "abc")
            rows.append((False, c.get("/api/v1/me").status_code == 200))
            c.set_cookie("fv_session", token)
            c.post("/api/v1/auth/logout-all")
            c.set_cookie("fv_session", token)
            rows.append((False, c.get("/api/v1/me").status_code == 200))
            c.post("/api/v1/auth/login", json={"email": email, "password": "Guard2026x"})
            fresh = c.get_cookie("fv_session").value
            c.delete("/api/v1/me", json={"password": "Guard2026x"})
            c.set_cookie("fv_session", fresh)
            rows.append((False, c.get("/api/v1/me").status_code == 200))
            c.delete_cookie("fv_session")
            rows.append((False, c.get("/api/v1/me").status_code == 200))
    results["Session guard"] = score(rows)

    SessionLocal.remove()
    Base.metadata.drop_all(engine)

    print(f"{'Task':<22}{'Samples':>8}{'TP':>5}{'TN':>5}{'FP':>4}{'FN':>4}{'Accuracy':>10}{'Precision':>11}{'Recall':>8}")
    for task, s in results.items():
        print(f"{task:<22}{s['samples']:>8}{s['TP']:>5}{s['TN']:>5}{s['FP']:>4}{s['FN']:>4}{s['accuracy']:>10.1%}{s['precision']:>11.1%}{s['recall']:>8.1%}")


if __name__ == "__main__":
    main()
