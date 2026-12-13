"""Slice 2 of the shops spec: /api/shops, shops in /api/list, shop_id on item
POST/PATCH, and the three SSE events."""

import pytest


@pytest.fixture
def events(client):
    """Every (event, data) the bus publishes during the test."""
    seen: list[tuple[str, dict]] = []
    bus = client.app.state.bus
    original = bus.publish

    def spy(event, data):
        seen.append((event, data))
        original(event, data)

    bus.publish = spy
    return seen


def _shop(client, name="Market"):
    r = client.post("/api/shops", json={"name": name})
    assert r.status_code == 201, r.text
    return r.json()


def test_shops_start_empty_and_list_includes_them(client):
    assert client.get("/api/shops").json() == []
    assert client.get("/api/list").json()["shops"] == []


def test_create_shop_publishes_and_lists(client, events):
    shop = _shop(client)
    assert shop["name"] == "Market"
    assert client.get("/api/shops").json() == [shop]
    assert client.get("/api/list").json()["shops"] == [shop]
    assert ("shop_added", shop) in events


def test_create_duplicate_shop_is_409(client):
    _shop(client)
    assert client.post("/api/shops", json={"name": " market "}).status_code == 409


def test_create_blank_shop_is_422(client):
    assert client.post("/api/shops", json={"name": "   "}).status_code == 422


def test_rename_shop(client, events):
    shop = _shop(client)
    r = client.patch(f"/api/shops/{shop['id']}", json={"name": "Farmers market"})
    assert r.status_code == 200
    assert r.json() == {"id": shop["id"], "name": "Farmers market"}
    assert ("shop_updated", r.json()) in events


def test_rename_to_taken_is_409_and_unknown_is_404(client):
    _shop(client)
    boots = _shop(client, "Boots")
    assert client.patch(f"/api/shops/{boots['id']}", json={"name": "MARKET"}).status_code == 409
    assert client.patch("/api/shops/nope", json={"name": "X"}).status_code == 404


def test_delete_shop_untags_and_publishes_once(client, events):
    shop = _shop(client)
    item = client.post("/api/items", json={"name": "honey", "shop_id": shop["id"]}).json()
    r = client.delete(f"/api/shops/{shop['id']}")
    assert r.status_code == 200
    assert r.json() == {"untagged": 1}
    assert ("shop_removed", {"id": shop["id"]}) in events
    # Clients untag locally on shop_removed; no per-item frames.
    assert not [e for e in events if e[0] == "item_updated"]
    listed = client.get("/api/list").json()
    assert listed["shops"] == []
    [row] = [i for aisle in listed["active"].values() for i in aisle]
    assert row["id"] == item["id"]
    assert row["shop_id"] is None


def test_delete_unknown_shop_is_404(client):
    assert client.delete("/api/shops/nope").status_code == 404


def test_post_item_shop_is_tri_state(client):
    shop = _shop(client)
    tagged = client.post("/api/items", json={"name": "honey", "shop_id": shop["id"]}).json()
    assert tagged["shop_id"] == shop["id"]
    # Absent: sticky memory brings jam's next add back to the shop.
    jam = client.post("/api/items", json={"name": "jam", "shop_id": shop["id"]}).json()
    client.delete(f"/api/items/{jam['id']}")
    again = client.post("/api/items", json={"name": "jam"}).json()
    assert again["shop_id"] == shop["id"]
    # Explicit null: general.
    general = client.post("/api/items", json={"name": "honey", "shop_id": None}).json()
    assert general["shop_id"] is None


def test_post_item_unknown_shop_never_rejects(client):
    r = client.post("/api/items", json={"name": "honey", "shop_id": "gone"})
    assert r.status_code == 200
    assert r.json()["shop_id"] is None


def _buy(client, item_id):
    client.patch(f"/api/items/{item_id}", json={"status": "checked"})
    client.post("/api/list/clear-checked")


def test_post_item_restore_does_not_rewrite_memory(client):
    market = _shop(client)
    boots = _shop(client, "Boots")
    socks = client.post("/api/items", json={"name": "socks", "shop_id": market["id"]}).json()
    _buy(client, socks["id"])
    restored = client.post(
        "/api/items", json={"name": "socks", "shop_id": boots["id"], "restore": True}
    ).json()
    assert restored["shop_id"] == boots["id"]
    _buy(client, restored["id"])
    again = client.post("/api/items", json={"name": "socks"}).json()
    assert again["shop_id"] == market["id"]


def test_patch_item_shop_and_null_survives(client, events):
    shop = _shop(client)
    item = client.post("/api/items", json={"name": "honey"}).json()
    r = client.patch(f"/api/items/{item['id']}", json={"shop_id": shop["id"]})
    assert r.status_code == 200 and r.json()["shop_id"] == shop["id"]
    assert ("item_updated", r.json()) in events
    r = client.patch(f"/api/items/{item['id']}", json={"shop_id": None})
    assert r.status_code == 200 and r.json()["shop_id"] is None


def test_patch_item_unknown_shop_is_409(client):
    item = client.post("/api/items", json={"name": "honey"}).json()
    assert client.patch(f"/api/items/{item['id']}", json={"shop_id": "gone"}).status_code == 409


def test_patch_item_null_status_is_still_dropped(client):
    """The pre-existing null-dropping for status/sort_key is unchanged."""
    item = client.post("/api/items", json={"name": "honey"}).json()
    r = client.patch(f"/api/items/{item['id']}", json={"status": None})
    assert r.status_code == 200 and r.json()["status"] == "active"


def test_patch_item_null_shop_clears_memory(client):
    shop = _shop(client)
    item = client.post("/api/items", json={"name": "jam", "shop_id": shop["id"]}).json()
    client.patch(f"/api/items/{item['id']}", json={"shop_id": None})
    _buy(client, item["id"])
    assert client.post("/api/items", json={"name": "jam"}).json()["shop_id"] is None


def test_post_item_unknown_shop_falls_back_to_memory(client):
    shop = _shop(client)
    item = client.post("/api/items", json={"name": "jam", "shop_id": shop["id"]}).json()
    _buy(client, item["id"])
    again = client.post("/api/items", json={"name": "jam", "shop_id": "gone"}).json()
    assert again["shop_id"] == shop["id"]


@pytest.mark.parametrize("token", ["tok-ring", "tok-mcp"])
def test_machine_tokens_cannot_manage_shops_but_can_read_and_tag(client, token):
    shop = _shop(client)
    machine = {"Authorization": f"Bearer {token}"}
    assert client.post("/api/shops", json={"name": "X"}, headers=machine).status_code == 403
    assert client.patch(f"/api/shops/{shop['id']}", json={"name": "X"}, headers=machine).status_code == 403
    assert client.delete(f"/api/shops/{shop['id']}", headers=machine).status_code == 403
    assert client.get("/api/shops", headers=machine).json() == [shop]
    tagged = client.post(
        "/api/items", json={"name": "jam", "shop_id": shop["id"]}, headers=machine
    ).json()
    assert tagged["shop_id"] == shop["id"]


def test_shop_names_are_capped_so_a_chip_stays_a_chip(client):
    from trug.repo import SHOP_NAME_MAX

    assert client.post("/api/shops", json={"name": "x" * (SHOP_NAME_MAX + 1)}).status_code == 422
    ok = client.post("/api/shops", json={"name": "y" * SHOP_NAME_MAX})
    assert ok.status_code == 201
    renamed = client.patch(f"/api/shops/{ok.json()['id']}", json={"name": "z" * (SHOP_NAME_MAX + 1)})
    assert renamed.status_code == 422
