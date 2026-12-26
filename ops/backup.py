"""FitVerse database backup, restore and restore drill.

Uses mysqldump / mysql from the official MySQL Docker image, so the only thing needed is Docker.
Works for the local database and for Aiven (TLS: the CA file from ?ssl_ca=... in the URL).

  python ops/backup.py backup  [--url DATABASE_URL] [--out backups/]
  python ops/backup.py restore FILE.sql.gz --url TARGET_DATABASE_URL --yes
  python ops/backup.py drill   [--url DATABASE_URL]     # back up, restore into a scratch DB, compare, drop it

DATABASE_URL is read from the environment or the repo's .env when --url is not given.
Backups contain personal data (measurements, emails): keep them encrypted at rest
(an encrypted disk or bucket) and delete them after 30 days, as the Privacy Policy says.
"""

from __future__ import annotations

import argparse
import datetime as dt
import gzip
import os
import subprocess
import sys
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

ROOT = Path(__file__).resolve().parents[1]
IMAGE = "mysql:8.4"


def _env_url() -> str:
    if os.environ.get("DATABASE_URL"):
        return os.environ["DATABASE_URL"]
    env = ROOT / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf8").splitlines():
            if line.startswith("DATABASE_URL="):
                return line.split("=", 1)[1].strip()
    sys.exit("Set DATABASE_URL or pass --url.")


class Db:
    def __init__(self, url: str):
        u = urlparse(url.replace("mysql+pymysql://", "mysql://"))
        self.user, self.password = unquote(u.username or ""), unquote(u.password or "")
        host = u.hostname or "127.0.0.1"
        # from inside a container, "this machine" is host.docker.internal
        self.host = "host.docker.internal" if host in ("127.0.0.1", "localhost") else host
        self.port, self.name = u.port or 3306, u.path.lstrip("/")
        self.ca = (parse_qs(u.query).get("ssl_ca") or [None])[0]

    def with_name(self, name: str) -> "Db":
        other = Db.__new__(Db)
        other.__dict__ = {**self.__dict__, "name": name}
        return other

    def _docker(self, tool: str, args: list[str], data: bytes | None = None, stdout=None) -> subprocess.CompletedProcess:
        cmd = ["docker", "run", "--rm", "-i", "--add-host=host.docker.internal:host-gateway", "-e", "MYSQL_PWD"]
        tls = []
        if self.ca:
            cmd += ["-v", f"{Path(self.ca).resolve()}:/ca.pem:ro"]
            tls = ["--ssl-mode=VERIFY_IDENTITY", "--ssl-ca=/ca.pem"]
        cmd += [IMAGE, tool, "-h", self.host, "-P", str(self.port), "-u", self.user, *tls, *args]
        env = {**os.environ, "MYSQL_PWD": self.password}       # never on the command line
        return subprocess.run(cmd, input=data, stdout=stdout, stderr=subprocess.PIPE, env=env, check=False)

    def sql(self, query: str, db: str | None = None) -> str:
        r = self._docker("mysql", ["-N", "-B", *([db] if db else []), "-e", query], stdout=subprocess.PIPE)
        if r.returncode:
            sys.exit(r.stderr.decode(errors="replace"))
        return r.stdout.decode()


def backup(db: Db, out_dir: Path) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d-%H%M%SZ")
    path = out_dir / f"{db.name}-{stamp}.sql.gz"
    tmp = path.with_suffix(".tmp")
    with open(tmp, "wb") as raw, gzip.open(raw, "wb") as gz:
        # --single-transaction: a consistent snapshot without locking the live site
        r = db._docker("mysqldump", ["--single-transaction", "--routines", "--triggers", "--set-gtid-purged=OFF",
                                     "--no-tablespaces", "--default-character-set=utf8mb4", db.name], stdout=subprocess.PIPE)
        if r.returncode:
            tmp.unlink(missing_ok=True)
            sys.exit("Backup failed:\n" + r.stderr.decode(errors="replace"))
        gz.write(r.stdout)
    tmp.replace(path)
    print(f"Backup written: {path} ({path.stat().st_size / 1024:.0f} KB)")
    return path


def restore(path: Path, db: Db) -> None:
    with gzip.open(path, "rb") as gz:
        data = gz.read()
    r = db._docker("mysql", ["--default-character-set=utf8mb4", db.name], data=data, stdout=subprocess.PIPE)
    if r.returncode:
        sys.exit("Restore failed:\n" + r.stderr.decode(errors="replace"))
    print(f"Restored {path.name} into {db.name}")


def fingerprint(db: Db) -> dict[str, tuple[int, str]]:
    """Row count and checksum of every table."""
    tables = db.sql("SHOW TABLES", db.name).split()
    out = {}
    for t in tables:
        n = int(db.sql(f"SELECT COUNT(*) FROM `{t}`", db.name).strip())
        chk = db.sql(f"CHECKSUM TABLE `{t}`", db.name).split()[-1]
        out[t] = (n, chk)
    return out


def _empty(db: Db) -> None:
    tables = db.sql("SHOW TABLES", db.name).split()
    if tables:
        db.sql("SET FOREIGN_KEY_CHECKS=0; " + "; ".join(f"DROP TABLE `{t}`" for t in tables), db.name)


def drill(db: Db, out_dir: Path, scratch_name: str | None = None) -> None:
    """Back up, restore into a scratch database, compare every table, then empty the scratch.
    The scratch is <db>_restore_drill (created if the user may), or --scratch NAME."""
    scratch = db.with_name(scratch_name or f"{db.name}_restore_drill")
    if scratch.name == db.name:
        sys.exit("The scratch database must not be the live one.")
    if not scratch_name:
        db.sql(f"CREATE DATABASE IF NOT EXISTS `{scratch.name}` CHARACTER SET utf8mb4")
    before = fingerprint(db)
    path = backup(db, out_dir)
    _empty(scratch)
    try:
        t0 = dt.datetime.now()
        restore(path, scratch)
        took = (dt.datetime.now() - t0).total_seconds()
        after = fingerprint(scratch)
    finally:
        _empty(scratch)
        if not scratch_name:
            db.sql(f"DROP DATABASE IF EXISTS `{scratch.name}`")
    rows = sum(n for n, _ in before.values())
    bad = [t for t in before if before[t] != after.get(t)]
    print(f"Tables: {len(before)}  rows: {rows}  restore took {took:.1f}s")
    if bad or set(after) != set(before):
        sys.exit(f"DRILL FAILED: differences in {bad or set(after) ^ set(before)}")
    print("DRILL PASSED: every table's row count and checksum match the live database.")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("action", choices=["backup", "restore", "drill"])
    ap.add_argument("file", nargs="?")
    ap.add_argument("--url")
    ap.add_argument("--out", default=str(ROOT / "backups"))
    ap.add_argument("--scratch", help="drill: an existing empty database to restore into (if the user can't create one)")
    ap.add_argument("--yes", action="store_true", help="confirm overwriting the target database")
    a = ap.parse_args()
    db = Db(a.url or _env_url())
    if a.action == "backup":
        backup(db, Path(a.out))
    elif a.action == "drill":
        drill(db, Path(a.out), a.scratch)
    else:
        if not a.file or not a.yes:
            sys.exit("restore needs FILE and --yes (it overwrites tables in the target database).")
        restore(Path(a.file), db)


if __name__ == "__main__":
    main()
