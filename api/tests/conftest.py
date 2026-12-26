import pytest

from fitverse_api import create_app
from fitverse_api.config import TestConfig
from fitverse_api.db import Base, SessionLocal
from fitverse_api.extensions import limiter


@pytest.fixture(scope="session")
def app():
    app = create_app(TestConfig)
    engine = app.extensions["engine"]
    assert "fitverse_test" in str(engine.url), "tests must never run against the real database"
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield app
    SessionLocal.remove()
    Base.metadata.drop_all(engine)


@pytest.fixture()
def client(app):
    with app.test_client() as c:
        yield c


@pytest.fixture(autouse=True)
def _clean_tables(app):
    yield
    limiter.reset()               # rate limits are per test, not per session
    from fitverse_api import cache
    cache.clear_local()           # so is the in-memory cache (Phase 27)
    engine = app.extensions["engine"]
    SessionLocal.remove()
    with engine.begin() as conn:
        for table in reversed(Base.metadata.sorted_tables):
            conn.execute(table.delete())
    app.extensions.pop("fv_server_words", None)      # approved server wording is cached per app: forget it with the tables


def signup(client, email="asha@example.com", password="Saree2026", name="Asha Raman", accept=True):
    return client.post("/api/v1/auth/signup", json={
        "name": name, "email": email, "password": password, "acceptPrivacy": accept,
    })
