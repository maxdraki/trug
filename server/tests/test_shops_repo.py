"""Shops: standing, named views over the one list (docs/superpowers/specs/2026-12-13-shops.md).

Slice 1a pins storage: the shops table, its CRUD, and the two nullable columns.
Slice 1b pins the tri-state ``shop_id`` on add, the sticky rule and memory writes.
"""

import sqlite3

import pytest
from trug.repo import Repository, ShopNameTaken, UnknownShop, shop_key


@pytest.fixture
def repo():
    return Repository(":memory:")


def _memory(repo, name_norm: str):
    """The catalogue's remembered shop for a name — not on any public surface yet."""
    with repo._lock:
        row = repo._conn.execute(
            "SELECT shop_id FROM catalog WHERE name_norm = ?", (name_norm,)
        ).fetchone()
    return row["shop_id"] if row is not None else None


# --- 1a: storage ------------------------------------------------------------


def test_shop_key_casefolds_and_collapses_whitespace_but_never_plural_folds():
    assert shop_key("  Farmers   Market ") == "farmers market"
    # normalise() would fold this onto "boot" if boots were ever an item.
    assert shop_key("Boots") == "boots"


def test_a_fresh_household_has_no_shops(repo):
    assert repo.list_shops() == []


def test_create_shop_returns_it_and_lists_in_creation_order(repo):
    market = repo.create_shop("Market")
    boots = repo.create_shop("  Boots ")
    assert market == {"id": market["id"], "name": "Market"}
    assert boots["name"] == "Boots"
    assert repo.list_shops() == [market, boots]


def test_create_shop_rejects_a_blank_name(repo):
    with pytest.raises(ValueError):
        repo.create_shop("   ")


def test_create_shop_rejects_a_name_taken_in_any_case(repo):
    repo.create_shop("Market")
    with pytest.raises(ShopNameTaken):
        repo.create_shop("market")
    assert len(repo.list_shops()) == 1


def test_rename_shop(repo):
    shop = repo.create_shop("Market")
    renamed = repo.rename_shop(shop["id"], "Farmers market")
    assert renamed == {"id": shop["id"], "name": "Farmers market"}
    assert repo.list_shops() == [renamed]


def test_rename_to_another_shops_name_is_taken(repo):
    repo.create_shop("Market")
    boots = repo.create_shop("Boots")
    with pytest.raises(ShopNameTaken):
        repo.rename_shop(boots["id"], "MARKET")


def test_a_case_only_rename_of_the_same_shop_succeeds(repo):
    shop = repo.create_shop("market")
    assert repo.rename_shop(shop["id"], "Market")["name"] == "Market"


def test_rename_unknown_shop_is_none(repo):
    assert repo.rename_shop("nope", "Market") is None


def test_items_carry_a_null_shop_id_by_default(repo):
    item, _ = repo.add_item(None, "milk", None, "pwa", "alice")
    assert item["shop_id"] is None
    assert repo.list_items()["active"][0]["shop_id"] is None


def test_delete_shop_untags_items_and_memory_but_deletes_nothing_else(repo):
    market = repo.create_shop("Market")
    honey, _ = repo.add_item(None, "honey", None, "pwa", "alice", shop_id=market["id"])
    jam, _ = repo.add_item(None, "jam", None, "pwa", "alice", shop_id=market["id"])
    repo.set_status(jam["id"], "checked")
    milk, _ = repo.add_item(None, "milk", None, "pwa", "alice")

    assert repo.delete_shop(market["id"]) == 2

    assert repo.list_shops() == []
    items = repo.list_items()
    assert {i["name"]: i["shop_id"] for i in items["active"] + items["checked"]} == {
        "Honey": None,
        "Jam": None,
        "Milk": None,
    }
    assert _memory(repo, "honey") is None


def test_delete_shop_also_forgets_it_on_a_stashed_catalogue_row(repo):
    market = repo.create_shop("Market")
    honey, _ = repo.add_item(None, "honey", None, "pwa", "alice", shop_id=market["id"])
    repo.delete_item(honey["id"])  # stashes the catalogue row, shop memory intact
    repo.delete_shop(market["id"])
    assert _memory(repo, "honey") is None


def test_delete_unknown_shop_is_none(repo):
    assert repo.delete_shop("nope") is None


def test_migration_adds_shop_columns_to_an_old_db(tmp_path):
    dbfile = tmp_path / "old.db"
    conn = sqlite3.connect(str(dbfile))
    conn.executescript(
        """
        CREATE TABLE items (id TEXT PRIMARY KEY, name TEXT NOT NULL,
            name_norm TEXT NOT NULL, note TEXT, icon TEXT, category TEXT,
            status TEXT NOT NULL DEFAULT 'active', source TEXT, added_by TEXT,
            created_at TEXT NOT NULL, checked_at TEXT, sort_key REAL);
        CREATE TABLE catalog (name_norm TEXT PRIMARY KEY, display_name TEXT NOT NULL,
            icon TEXT, category TEXT, times_added INTEGER NOT NULL DEFAULT 0,
            last_added TEXT, retired_at TEXT);
        INSERT INTO items (id, name, name_norm, status, created_at, sort_key)
            VALUES ('a', 'Apple', 'apple', 'active', '2020-01-01T00:00:00+00:00', 1);
        """
    )
    conn.commit()
    conn.close()

    repo = Repository(str(dbfile))
    assert repo.list_items()["active"][0]["shop_id"] is None
    shop = repo.create_shop("Market")
    repo.update_item("a", shop_id=shop["id"])
    # And reopening a migrated DB is a no-op.
    assert Repository(str(dbfile)).get_item("a")["shop_id"] == shop["id"]


# --- 1b: tri-state shop_id, sticky rule, memory -------------------------------


def test_new_item_with_no_memory_lands_untagged(repo):
    repo.create_shop("Market")
    item, _ = repo.add_item(None, "honey", None, "ring", "alice")
    assert item["shop_id"] is None


def test_explicit_shop_tags_a_new_item_and_is_remembered(repo):
    market = repo.create_shop("Market")
    item, created = repo.add_item(None, "honey", None, "pwa", "alice", shop_id=market["id"])
    assert created
    assert item["shop_id"] == market["id"]
    assert _memory(repo, "honey") == market["id"]


def test_sticky_memory_tags_the_next_new_add_from_anywhere(repo):
    market = repo.create_shop("Market")
    honey, _ = repo.add_item(None, "honey", None, "pwa", "alice", shop_id=market["id"])
    repo.set_status(honey["id"], "checked")
    repo.clear_checked()
    again, created = repo.add_item(None, "Honey", None, "ring", "alice")
    assert created
    assert again["shop_id"] == market["id"]


def test_explicit_null_makes_a_new_item_general_despite_memory(repo):
    market = repo.create_shop("Market")
    honey, _ = repo.add_item(None, "honey", None, "pwa", "alice", shop_id=market["id"])
    repo.delete_item(honey["id"])
    again, _ = repo.add_item(None, "honey", None, "pwa", "alice", shop_id=None)
    assert again["shop_id"] is None
    assert _memory(repo, "honey") is None


def test_explicit_shop_moves_an_already_active_item_and_rewrites_memory(repo):
    market = repo.create_shop("Market")
    boots = repo.create_shop("Boots")
    repo.add_item(None, "socks", None, "pwa", "alice", shop_id=market["id"])
    moved, created = repo.add_item(None, "socks", None, "pwa", "bob", shop_id=boots["id"])
    assert not created
    assert moved["shop_id"] == boots["id"]
    assert _memory(repo, "socks") == boots["id"]


def test_absent_shop_leaves_an_already_active_item_where_it_is(repo):
    market = repo.create_shop("Market")
    repo.add_item(None, "honey", None, "pwa", "alice", shop_id=market["id"])
    merged, _ = repo.add_item(None, "honey", "runny", "ring", "alice")
    assert merged["shop_id"] == market["id"]


def test_a_revived_checked_row_keeps_its_own_shop_when_none_is_passed(repo):
    market = repo.create_shop("Market")
    honey, _ = repo.add_item(None, "honey", None, "pwa", "alice", shop_id=market["id"])
    repo.set_status(honey["id"], "checked")
    repo.forget_catalog("honey")  # hard-deletes the memory
    revived, created = repo.add_item(None, "honey", None, "ring", "alice")
    assert not created
    assert revived["id"] == honey["id"]
    assert revived["shop_id"] == market["id"]


def test_an_explicit_shop_on_revive_wins(repo):
    market = repo.create_shop("Market")
    honey, _ = repo.add_item(None, "honey", None, "pwa", "alice", shop_id=market["id"])
    repo.set_status(honey["id"], "checked")
    revived, _ = repo.add_item(None, "honey", None, "pwa", "alice", shop_id=None)
    assert revived["shop_id"] is None


def test_an_unknown_shop_on_add_is_treated_as_absent_and_never_wedges(repo):
    item, created = repo.add_item(None, "honey", None, "pwa", "alice", shop_id="gone")
    assert created
    assert item["shop_id"] is None
    assert _memory(repo, "honey") is None


def test_remember_false_restores_a_shop_without_touching_memory(repo):
    """Undo replays pass each item's original shop; that is not a new choice."""
    market = repo.create_shop("Market")
    boots = repo.create_shop("Boots")
    socks, _ = repo.add_item(None, "socks", None, "pwa", "alice", shop_id=market["id"])
    repo.set_status(socks["id"], "checked")
    repo.clear_checked()
    repo.add_item(None, "socks", None, "pwa", "alice", shop_id=boots["id"], remember=False)
    assert _memory(repo, "socks") == market["id"]


def test_an_idempotent_replay_by_id_changes_nothing(repo):
    market = repo.create_shop("Market")
    item, _ = repo.add_item("fixed-id", "honey", None, "pwa", "alice")
    replay, created = repo.add_item("fixed-id", "honey", None, "pwa", "alice", shop_id=market["id"])
    assert not created
    assert replay["shop_id"] is None


def test_update_item_sets_shop_and_memory(repo):
    market = repo.create_shop("Market")
    honey, _ = repo.add_item(None, "honey", None, "pwa", "alice")
    updated = repo.update_item(honey["id"], shop_id=market["id"])
    assert updated["shop_id"] == market["id"]
    assert _memory(repo, "honey") == market["id"]


def test_update_item_null_shop_clears_item_and_memory(repo):
    market = repo.create_shop("Market")
    honey, _ = repo.add_item(None, "honey", None, "pwa", "alice", shop_id=market["id"])
    updated = repo.update_item(honey["id"], shop_id=None)
    assert updated["shop_id"] is None
    assert _memory(repo, "honey") is None


def test_update_item_unknown_shop_raises_and_changes_nothing(repo):
    honey, _ = repo.add_item(None, "honey", None, "pwa", "alice")
    with pytest.raises(UnknownShop):
        repo.update_item(honey["id"], shop_id="gone")
    assert repo.get_item(honey["id"])["shop_id"] is None


def test_rename_unknown_shop_to_a_taken_name_is_none_not_taken(repo):
    repo.create_shop("Market")
    assert repo.rename_shop("nope", "Market") is None


def test_delete_then_readd_inside_the_stash_window_keeps_the_shop(repo):
    """The swipe-delete undo re-adds by name; the stashed row kept its memory."""
    market = repo.create_shop("Market")
    honey, _ = repo.add_item(None, "honey", None, "pwa", "alice", shop_id=market["id"])
    repo.delete_item(honey["id"])
    again, created = repo.add_item(None, "honey", None, "pwa", "alice")
    assert created
    assert again["shop_id"] == market["id"]


def test_update_item_on_a_missing_item_returns_none_and_leaves_memory(repo):
    market = repo.create_shop("Market")
    repo.add_item(None, "honey", None, "pwa", "alice")
    assert repo.update_item("nope", shop_id=market["id"]) is None
    assert _memory(repo, "honey") is None


def test_remember_false_on_an_active_merge_moves_without_memory(repo):
    market = repo.create_shop("Market")
    boots = repo.create_shop("Boots")
    repo.add_item(None, "socks", None, "pwa", "alice", shop_id=market["id"])
    moved, _ = repo.add_item(None, "socks", None, "pwa", "alice", shop_id=boots["id"], remember=False)
    assert moved["shop_id"] == boots["id"]
    assert _memory(repo, "socks") == market["id"]


def test_remember_false_on_revive_moves_without_memory(repo):
    market = repo.create_shop("Market")
    socks, _ = repo.add_item(None, "socks", None, "pwa", "alice", shop_id=market["id"])
    repo.set_status(socks["id"], "checked")
    revived, _ = repo.add_item(None, "socks", None, "pwa", "alice", shop_id=None, remember=False)
    assert revived["shop_id"] is None
    assert _memory(repo, "socks") == market["id"]


def test_explicit_null_on_revive_clears_memory(repo):
    market = repo.create_shop("Market")
    socks, _ = repo.add_item(None, "socks", None, "pwa", "alice", shop_id=market["id"])
    repo.set_status(socks["id"], "checked")
    repo.add_item(None, "socks", None, "pwa", "alice", shop_id=None)
    assert _memory(repo, "socks") is None
