"""Slice 3 of the shops spec: MCP sees and uses shops by name, never by id."""

from test_mcp import call, make_client, rpc


def _client_with_market():
    c = make_client()
    c.app.state.repo.create_shop("Market")
    return c


def _items(data):
    return [i for aisle in data["active"].values() for i in aisle] + data["checked"]


def test_tools_list_includes_list_shops_and_shop_arguments():
    tools = {t["name"]: t for t in rpc(make_client(), "tools/list").json()["result"]["tools"]}
    assert "list_shops" in tools
    assert "shop" in tools["get_shopping_list"]["inputSchema"]["properties"]
    assert "shop" in tools["add_items"]["inputSchema"]["properties"]


def test_list_shops_returns_names():
    c = _client_with_market()
    assert call(c, "list_shops")["structuredContent"] == {"shops": ["Market"]}


def test_add_items_with_shop_tags_by_name_and_items_carry_shop_names():
    c = _client_with_market()
    added = call(c, "add_items", {"items": [{"name": "jam"}], "shop": "market"})
    item = added["structuredContent"]["added"][0]
    assert item["shop"] == "Market"
    assert "shop_id" not in item


def test_add_items_with_shop_moves_an_existing_item():
    c = _client_with_market()
    call(c, "add_items", {"items": [{"name": "socks"}]})
    call(c, "add_items", {"items": [{"name": "socks"}], "shop": "Market"})
    listed = call(c, "get_shopping_list")["structuredContent"]
    assert [i["shop"] for i in _items(listed)] == ["Market"]


def test_add_items_unknown_shop_errors_listing_real_shops_and_adds_nothing():
    c = _client_with_market()
    result = call(c, "add_items", {"items": [{"name": "jam"}], "shop": "Mrket"})
    assert result["isError"] is True
    assert result["structuredContent"]["shops"] == ["Market"]
    assert _items(call(c, "get_shopping_list")["structuredContent"]) == []
    assert c.app.state.repo.list_shops()[0]["name"] == "Market"
    assert len(c.app.state.repo.list_shops()) == 1


def test_get_shopping_list_filters_by_shop():
    c = _client_with_market()
    call(c, "add_items", {"items": [{"name": "jam"}], "shop": "Market"})
    call(c, "add_items", {"items": [{"name": "milk"}]})
    market = call(c, "get_shopping_list", {"shop": "Market"})["structuredContent"]
    assert [i["name"] for i in _items(market)] == ["Jam"]
    everything = call(c, "get_shopping_list")["structuredContent"]
    assert {i["name"]: i["shop"] for i in _items(everything)} == {"Jam": "Market", "Milk": None}


def test_get_shopping_list_unknown_shop_errors():
    c = _client_with_market()
    result = call(c, "get_shopping_list", {"shop": "Mrket"})
    assert result["isError"] is True
    assert result["structuredContent"]["shops"] == ["Market"]


def test_check_item_reports_the_shop_name():
    c = _client_with_market()
    call(c, "add_items", {"items": [{"name": "jam"}], "shop": "Market"})
    matched = call(c, "check_item", {"name_or_id": "jam"})["structuredContent"]["matched"]
    assert matched["shop"] == "Market"


def test_blank_shop_argument_means_no_shop():
    c = _client_with_market()
    added = call(c, "add_items", {"items": [{"name": "jam"}], "shop": "  "})
    assert added.get("isError") is not True
    assert added["structuredContent"]["added"][0]["shop"] is None
    listed = call(c, "get_shopping_list", {"shop": ""})
    assert [i["name"] for i in _items(listed["structuredContent"])] == ["Jam"]


def test_non_string_shop_is_invalid_params():
    c = _client_with_market()
    r = rpc(c, "tools/call", {"name": "add_items", "arguments": {"items": [{"name": "jam"}], "shop": 5}})
    assert r.json()["error"]["code"] == -32602
