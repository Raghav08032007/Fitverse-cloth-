"""Phase 4 · My Wardrobe, Occasion Planner, Family Board."""

from datetime import date, datetime, timedelta
from pathlib import Path

import pytest

from fitverse_api import planner
from fitverse_api.db import SessionLocal
from fitverse_api.models import WardrobeItem
from fitverse_api.wardrobe import WARDROBE_MEDIA
from fitverse_api.wardrobe_tagger import CATEGORIES, PALETTE

from conftest import signup

FIXTURES = Path(__file__).resolve().parents[2] / "web" / "e2e" / "fixtures"
TODAY = date(2026, 12, 1)


def mk(i, category, color, style=None, pattern="solid", worn=None, count=0, second=None):
    label, kind, default_style, _ = CATEGORIES[category]
    cols = [{"name": color, "hex": PALETTE[color][0], "share": 0.8}]
    if second:
        cols.append({"name": second, "hex": PALETTE[second][0], "share": 0.2})
    return {"id": i, "category": category, "kind": kind, "style": style or default_style, "pattern": pattern,
            "colors": cols, "lastWornAt": worn, "wearCount": count}


WARDROBE = [
    mk(1, "shirt", "white"), mk(2, "shirt", "sky blue"), mk(3, "tshirt", "black"), mk(4, "kurta", "maroon", second="gold"),
    mk(5, "kurta", "white"), mk(6, "trousers", "navy"), mk(7, "jeans", "blue"), mk(8, "shorts", "khaki"),
    mk(9, "track_pants", "grey"), mk(10, "dhoti", "cream"), mk(11, "nehru_jacket", "gold"), mk(12, "blazer", "navy"),
    mk(13, "formal_shoes", "brown"), mk(14, "flats", "gold"), mk(15, "sports_shoes", "white"), mk(16, "saree", "green", style="festive"),
    mk(17, "kurta", "mustard", pattern="embroidered", style="festive"), mk(18, "salwar", "white"),
]


def core_ok(items: list[dict], code: planner.DressCode) -> bool:
    kinds = [i["kind"] for i in items]
    complete = "one_piece" in kinds or ("top" in kinds and "bottom" in kinds)
    return complete and all(planner.item_allowed(i, code) for i in items)


# ------------------------------------------------------------------ planner

@pytest.mark.parametrize("occ", list(planner.OCCASIONS))
def test_every_suggestion_is_complete_and_passes_the_dress_code(occ):
    by_id = {i["id"]: i for i in WARDROBE}
    outs = planner.suggest(WARDROBE, occ, TODAY, n=5)
    for o in outs:
        items = [by_id[i] for i in o.ids]
        assert core_ok(items, planner.OCCASIONS[occ]), (occ, o.ids)
        assert len([i for i in items if i["kind"] == "footwear"]) <= 1


def test_wedding_never_leads_with_white_or_black_and_prefers_festive():
    by_id = {i["id"]: i for i in WARDROBE}
    outs = planner.suggest(WARDROBE, "wedding", TODAY, n=5)
    assert outs
    for o in outs:
        lead = next(by_id[i] for i in o.ids if by_id[i]["kind"] in ("top", "one_piece"))
        assert lead["colors"][0]["name"] not in ("white", "black")
        assert 8 not in o.ids and 9 not in o.ids and 3 not in o.ids  # shorts, track pants, t-shirt
    assert by_id[outs[0].ids[0]]["style"] in ("festive", "ethnic")


def test_office_and_interview_skip_casual_and_sporty_pieces():
    for occ in ("office", "interview"):
        for o in planner.suggest(WARDROBE, occ, TODAY, n=5):
            assert not {3, 8, 9, 15} & set(o.ids)
    top = planner.suggest(WARDROBE, "interview", TODAY, n=1)[0]
    assert {1, 6} <= set(top.ids) or {2, 6} <= set(top.ids)


def test_temple_suggests_traditional_wear():
    outs = planner.suggest(WARDROBE, "temple", TODAY, n=3)
    by_id = {i["id"]: i for i in WARDROBE}
    for o in outs:
        assert all(by_id[i]["category"] not in ("jeans", "shorts", "track_pants") for i in o.ids)
        assert any(by_id[i]["category"] in ("kurta", "saree", "dhoti", "salwar") for i in o.ids)


def test_an_outfit_worn_recently_for_the_same_occasion_is_not_repeated():
    first = planner.suggest(WARDROBE, "office", TODAY, n=1)[0]
    core = [i for i in first.ids if i in {1, 2, 4, 5, 6, 7, 10, 16, 17, 18}]
    log = [{"occasion": "office", "itemIds": first.ids, "wornOn": TODAY - timedelta(days=3)}]
    recent = planner.recent_outfits(log, "office", TODAY)
    again = planner.suggest(WARDROBE, "office", TODAY, n=5, recent=recent)
    assert all(not set(core) <= set(o.ids) for o in again)
    # a different crowd (a wedding) may still see it
    assert planner.recent_outfits(log, "wedding", TODAY) == set()


def test_recently_worn_pieces_rank_lower():
    fresh = planner.suggest(WARDROBE, "office", TODAY, n=1)[0]
    worn = [dict(i, lastWornAt=TODAY - timedelta(days=1)) if i["id"] in fresh.ids else i for i in WARDROBE]
    after = planner.suggest(worn, "office", TODAY, n=1)[0]
    assert set(after.ids) != set(fresh.ids)


def test_theme_colours_move_matching_outfits_up():
    plain = planner.suggest(WARDROBE, "festival", TODAY, n=1)[0]
    themed = planner.suggest(WARDROBE, "festival", TODAY, n=1, theme=["green"])[0]
    assert 16 in themed.ids  # the green saree
    assert any("theme" in r.lower() for r in themed.reasons)
    assert plain.ids != themed.ids or 16 in plain.ids


def test_user_avoid_colours_are_respected():
    for o in planner.suggest(WARDROBE, "wedding", TODAY, n=5, avoid=["maroon"]):
        assert 4 not in o.ids


def test_colour_pairs():
    assert planner.colour_pair("navy", "white")[0] == 1.0
    assert planner.colour_pair("maroon", "gold")[0] == 1.0
    assert planner.colour_pair("magenta", "orange")[0] < 0.5
    assert planner.colour_pair("blue", "navy")[0] >= 0.7


def test_missing_pieces_when_nothing_fits():
    only_casual = [mk(1, "tshirt", "black"), mk(2, "shorts", "khaki")]
    assert planner.suggest(only_casual, "wedding", TODAY) == []
    assert planner.missing_pieces(only_casual, "wedding")


def test_packing_covers_every_day_with_fewer_pieces():
    days = ["travel", "travel", "wedding", "temple", "travel"]
    res = planner.pack(WARDROBE, days, TODAY, top_wears=1, bottom_wears=3)
    assert len(res["days"]) == 5
    assert all(d["itemIds"] for d in res["days"])
    by_id = {i["id"]: i for i in WARDROBE}
    tops = [i for d in res["days"] for i in d["itemIds"] if by_id[i]["kind"] in ("top", "one_piece")]
    assert len(tops) == len(set(tops))  # each top once
    for d in res["days"]:
        assert core_ok([by_id[i] for i in d["itemIds"]], planner.OCCASIONS[d["occasion"]])
    assert len(res["packed"]) < res["naive"]


# ------------------------------------------------------------------ API: wardrobe

def _upload(client, name="garment-shirt.jpg"):
    data = (FIXTURES / name).read_bytes()
    from io import BytesIO
    return client.post("/api/v1/wardrobe/items", data={"photo": (BytesIO(data), name)},
                       headers={"X-FitVerse": "1"}, content_type="multipart/form-data")


def _add(user_email, category, color, **kw):
    from fitverse_api.models import User
    from sqlalchemy import select
    u = SessionLocal.scalar(select(User).where(User.email == user_email))
    label, kind, style, _ = CATEGORIES[category]
    it = WardrobeItem(user_id=u.id, name=f"{color} {label}", category=category, kind=kind, style=kw.get("style", style),
                      pattern=kw.get("pattern", "solid"), colors=[{"name": color, "hex": PALETTE[color][0], "share": 0.9}],
                      image=kw.get("image"))
    SessionLocal.add(it)
    SessionLocal.commit()
    return it.id


def test_wardrobe_needs_sign_in(client):
    assert client.get("/api/v1/wardrobe/items").status_code == 401
    assert _upload(client).status_code in (401, 403)


def test_upload_a_shirt_is_cut_out_tagged_and_private(client):
    signup(client)
    r = _upload(client)
    assert r.status_code == 201, r.get_json()
    item = r.get_json()["item"]
    assert item["kind"] == "top" and item["category"] in ("shirt", "tshirt", "top")
    assert item["colors"] and item["colors"][0]["name"] in PALETTE
    assert item["image"] and item["anchors"]
    assert client.get(item["image"]).status_code == 200
    # another account can't see it
    client.post("/api/v1/auth/logout")
    signup(client, email="ravi@example.com", name="Ravi K")
    assert client.get(item["image"]).status_code == 404
    assert client.get("/api/v1/wardrobe/items").get_json()["items"] == []


def test_photo_with_a_person_keeps_tags_but_no_picture(client):
    signup(client)
    before = set(WARDROBE_MEDIA.iterdir())
    r = _upload(client, "person-front.jpg")
    assert r.status_code == 201, r.get_json()
    item = r.get_json()["item"]
    assert item["personPhoto"] is True and item["image"] is None
    assert set(WARDROBE_MEDIA.iterdir()) == before


def test_correcting_tags(client):
    signup(client)
    iid = _add("asha@example.com", "tshirt", "black")
    r = client.patch(f"/api/v1/wardrobe/items/{iid}", json={"category": "kurta", "colors": ["maroon", "gold"], "style": "festive"})
    item = r.get_json()["item"]
    assert item["kind"] == "top" and item["category"] == "kurta" and [c["name"] for c in item["colors"]] == ["maroon", "gold"]
    assert client.patch(f"/api/v1/wardrobe/items/{iid}", json={"colors": ["sparkly"]}).status_code == 422
    assert client.patch(f"/api/v1/wardrobe/items/{iid}", json={"category": "spacesuit"}).status_code == 422


def test_delete_removes_the_picture(client):
    signup(client)
    item = _upload(client).get_json()["item"]
    files = set(WARDROBE_MEDIA.iterdir())
    assert client.delete(f"/api/v1/wardrobe/items/{item['id']}").status_code == 204
    assert len(set(WARDROBE_MEDIA.iterdir())) == len(files) - 1


def test_wear_log_updates_counts(client):
    signup(client)
    a, b = _add("asha@example.com", "shirt", "white"), _add("asha@example.com", "trousers", "navy")
    assert client.post("/api/v1/wardrobe/worn", json={"itemIds": [a, b], "occasion": "office", "date": "2026-11-28"}).status_code == 200
    items = {i["id"]: i for i in client.get("/api/v1/wardrobe/items").get_json()["items"]}
    assert items[a]["wearCount"] == 1 and items[a]["lastWornAt"] == "2026-11-28"
    other = _add("asha@example.com", "shirt", "black")
    client.post("/api/v1/auth/logout")
    signup(client, email="ravi@example.com", name="Ravi K")
    assert client.post("/api/v1/wardrobe/worn", json={"itemIds": [other]}).status_code == 422


# ------------------------------------------------------------------ API: occasions

def test_occasion_suggestions_plan_and_worn(client):
    signup(client)
    ids = [_add("asha@example.com", c, col) for c, col in
           [("shirt", "white"), ("shirt", "sky blue"), ("trousers", "navy"), ("kurta", "maroon"), ("salwar", "cream"), ("shorts", "khaki")]]
    r = client.post("/api/v1/occasions", json={"title": "Team review", "kind": "office", "startsOn": "2026-12-03"})
    assert r.status_code == 201
    oid = r.get_json()["occasion"]["id"]
    s = client.get(f"/api/v1/occasions/{oid}/suggestions").get_json()
    assert s["outfits"] and all(ids[5] not in o["itemIds"] for o in s["outfits"])
    pick = s["outfits"][0]["itemIds"]
    assert client.put(f"/api/v1/occasions/{oid}/plan", json={"date": "2026-12-03", "itemIds": pick}).status_code == 200
    assert client.post(f"/api/v1/occasions/{oid}/worn", json={"date": "2026-12-03"}).status_code == 200
    # the same office outfit isn't suggested again next week
    oid2 = client.post("/api/v1/occasions", json={"title": "Client call", "kind": "office", "startsOn": "2026-12-08"}).get_json()["occasion"]["id"]
    again = client.get(f"/api/v1/occasions/{oid2}/suggestions").get_json()["outfits"]
    core = [i for i in pick if i in ids[:5]]
    assert all(not set(core) <= set(o["itemIds"]) for o in again)


def test_occasion_validation(client):
    signup(client)
    bad = client.post("/api/v1/occasions", json={"title": "Trip", "kind": "travel", "startsOn": "2026-12-10", "endsOn": "2026-12-05"})
    assert bad.status_code == 422
    assert client.post("/api/v1/occasions", json={"title": "Party", "kind": "rave", "startsOn": "2026-12-10"}).status_code == 422
    assert client.post("/api/v1/occasions", json={"title": "x", "kind": "party", "startsOn": "2026-12-10", "theme": ["glitter"]}).status_code == 422


def test_trip_packing_list(client):
    signup(client)
    for c, col in [("tshirt", "black"), ("tshirt", "white"), ("tshirt", "olive"), ("jeans", "blue"), ("kurta", "maroon"),
                   ("kurta", "mustard"), ("dhoti", "cream"), ("sandals", "brown"), ("shirt", "sky blue")]:
        _add("asha@example.com", c, col)
    r = client.post("/api/v1/occasions", json={"title": "Madurai trip", "kind": "travel", "startsOn": "2026-12-10",
                                                "endsOn": "2026-12-13", "days": {"2026-12-11": "temple", "2026-12-12": "wedding"}})
    oid = r.get_json()["occasion"]["id"]
    p = client.get(f"/api/v1/occasions/{oid}/packing").get_json()
    assert [d["occasion"] for d in p["days"]] == ["travel", "temple", "wedding", "travel"]
    assert all(d["itemIds"] for d in p["days"])
    assert len(p["packed"]) < p["naive"]


def test_occasions_are_private(client):
    signup(client)
    oid = client.post("/api/v1/occasions", json={"title": "Diwali", "kind": "festival", "startsOn": "2026-11-08"}).get_json()["occasion"]["id"]
    client.post("/api/v1/auth/logout")
    signup(client, email="ravi@example.com", name="Ravi K")
    assert client.get(f"/api/v1/occasions/{oid}/suggestions").status_code == 404
    assert client.delete(f"/api/v1/occasions/{oid}").status_code == 404


# ------------------------------------------------------------------ API: Family Board

def test_family_board_end_to_end(client, app):
    signup(client)
    shirt = _add("asha@example.com", "saree", "maroon", image=None)
    board = client.post("/api/v1/boards", json={"title": "Priya's wedding", "kind": "wedding", "eventOn": "2026-12-20",
                                                "theme": ["maroon", "gold"]}).get_json()["board"]
    token = board["token"]
    assert len(token) >= 20
    r = client.post(f"/api/v1/boards/{token}/entries", json={"member": "Asha", "itemIds": [shirt]})
    assert r.status_code == 201
    entry = r.get_json()["board"]["entries"][0]
    assert entry["items"][0]["colors"][0]["name"] == "maroon"

    # Ravi adds his own look; can't add Asha's pieces
    client.post("/api/v1/auth/logout")
    signup(client, email="ravi@example.com", name="Ravi K")
    assert client.post(f"/api/v1/boards/{token}/entries", json={"member": "Ravi", "itemIds": [shirt]}).status_code == 422
    k1 = _add("ravi@example.com", "kurta", "gold")
    k2 = _add("ravi@example.com", "kurta", "magenta")
    client.post(f"/api/v1/boards/{token}/entries", json={"member": "Ravi", "itemIds": [k1]})
    b = client.post(f"/api/v1/boards/{token}/entries", json={"member": "Ravi", "itemIds": [k2]}).get_json()["board"]
    ravi_gold, ravi_mag = [e["id"] for e in b["entries"] if e["member"] == "Ravi"]
    client.post("/api/v1/auth/logout")

    # Grandma votes without an account; one pick per member per device
    with app.test_client() as anon:
        g = anon.get(f"/api/v1/boards/{token}").get_json()["board"]
        assert g["isOwner"] is False and len(g["entries"]) == 3
        assert anon.post(f"/api/v1/boards/{token}/votes", json={"entryId": ravi_mag}).status_code == 422  # name needed
        v = anon.post(f"/api/v1/boards/{token}/votes", json={"entryId": ravi_mag, "name": "Paati"})
        assert v.status_code == 200 and "fv_voter" in v.headers.get("Set-Cookie", "")
        assert v.get_json()["board"]["myVotes"] == {"Ravi": ravi_mag}
        v = anon.post(f"/api/v1/boards/{token}/votes", json={"entryId": ravi_gold, "name": "Paati"}).get_json()["board"]
        votes = {e["id"]: e["votes"] for e in v["entries"]}
        assert votes[ravi_gold] == 1 and votes[ravi_mag] == 0
        assert v["myVotes"] == {"Ravi": ravi_gold}
        # harmony: maroon (Asha) + gold (Ravi) both on theme
        assert set(v["harmony"]["onTheme"]) == {"Asha", "Ravi"} and v["harmony"]["clashes"] == []
        # pictures only for pieces on the board
        assert anon.get(f"/api/v1/boards/{token}/items/{k1}/image").status_code == 404  # k1 has no picture
        assert anon.post(f"/api/v1/boards/{token}/entries", json={"member": "X", "itemIds": [k1]}).status_code == 401
        assert anon.delete(f"/api/v1/boards/{token}").status_code == 401

    # A second device is a second voter
    with app.test_client() as anon2:
        v = anon2.post(f"/api/v1/boards/{token}/votes", json={"entryId": ravi_gold, "name": "Mama"}).get_json()["board"]
        assert {e["id"]: e["votes"] for e in v["entries"]}[ravi_gold] == 2

    # Owner closes voting; others can't delete the board
    signup(client, email="kumar@example.com", name="Kumar")
    assert client.delete(f"/api/v1/boards/{token}").status_code == 403
    client.post("/api/v1/auth/logout")
    client.post("/api/v1/auth/login", json={"email": "asha@example.com", "password": "Saree2026"})
    assert client.patch(f"/api/v1/boards/{token}", json={"closed": True}).get_json()["board"]["closed"] is True
    with app.test_client() as anon3:
        assert anon3.post(f"/api/v1/boards/{token}/votes", json={"entryId": ravi_gold, "name": "Late"}).status_code == 409
    assert client.delete(f"/api/v1/boards/{token}").status_code == 204
    assert client.get(f"/api/v1/boards/{token}").status_code == 404


def test_board_clash_is_reported(client):
    signup(client)
    a = _add("asha@example.com", "saree", "magenta")
    b = _add("asha@example.com", "kurta", "orange")
    token = client.post("/api/v1/boards", json={"title": "Pongal", "kind": "festival"}).get_json()["board"]["token"]
    client.post(f"/api/v1/boards/{token}/entries", json={"member": "Amma", "itemIds": [a]})
    h = client.post(f"/api/v1/boards/{token}/entries", json={"member": "Appa", "itemIds": [b]}).get_json()["board"]["harmony"]
    assert h["clashes"] and set(h["clashes"][0]["members"]) == {"Amma", "Appa"}


def test_board_picture_is_served_only_when_on_board(client):
    signup(client)
    item = _upload(client).get_json()["item"]
    other = _upload(client).get_json()["item"]
    token = client.post("/api/v1/boards", json={"title": "Office party", "kind": "party"}).get_json()["board"]["token"]
    client.post(f"/api/v1/boards/{token}/entries", json={"member": "Asha", "itemIds": [item["id"]]})
    client.post("/api/v1/auth/logout")
    assert client.get(f"/api/v1/boards/{token}/items/{item['id']}/image").status_code == 200
    assert client.get(f"/api/v1/boards/{token}/items/{other['id']}/image").status_code == 404


def test_remove_just_the_picture(client):
    signup(client)
    item = _upload(client).get_json()["item"]
    before = len(list(WARDROBE_MEDIA.iterdir()))
    r = client.delete(f"/api/v1/wardrobe/items/{item['id']}/image")
    assert r.status_code == 200 and r.get_json()["item"]["image"] is None
    assert r.get_json()["item"]["category"] == item["category"]
    assert len(list(WARDROBE_MEDIA.iterdir())) == before - 1
    assert client.get(item["image"]).status_code == 404
