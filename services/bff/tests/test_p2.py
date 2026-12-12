from decimal import Decimal

import pytest

from app.chains import ProviderError, rpc_batch

OWNER = "0x" + "a" * 40
TOKEN = "0x" + "b" * 40
SPENDER = "0x" + "c" * 40


def wallet(client, headers):
    return client.post(
        "/api/v1/wallets", headers=headers, json={"label": "P2", "address": OWNER}
    ).json


def trade(client, headers, side, quantity, total, date, fees="0", chain_id=1):
    return client.post(
        "/api/v1/accounting",
        headers=headers,
        json={
            "chain_id": chain_id,
            "side": side,
            "quantity": quantity,
            "total_usd": total,
            "fee_usd": fees,
            "occurred_at": date,
        },
    )


def test_fifo_fees_partial_lots_export_and_delete_dependencies(client, headers):
    first = trade(client, headers, "buy", "2", "200", "2025-01-01T00:00:00Z", "10")
    assert first.status_code == 201
    first_id = first.json["trades"][0]["id"]
    assert trade(client, headers, "buy", "1", "200", "2025-02-01T00:00:00Z").status_code == 201
    sale = trade(client, headers, "sell", "2.5", "500", "2025-03-01T00:00:00Z", "5")
    assert sale.status_code == 201
    report = sale.json
    assert Decimal(report["trades"][-1]["cost_basis_usd"]) == Decimal("310")
    assert Decimal(report["trades"][-1]["realized_gain_usd"]) == Decimal("185")
    assert Decimal(report["summary"][0]["quantity"]) == Decimal("0.5")
    assert Decimal(report["summary"][0]["remaining_cost_usd"]) == Decimal("100")
    assert Decimal(report["summary"][0]["average_buy_price_usd"]) == Decimal("200")
    assert client.delete(f"/api/v1/accounting/{first_id}", headers=headers).status_code == 409
    csv = client.get("/api/v1/accounting/export.csv", headers=headers)
    assert csv.status_code == 200 and csv.mimetype == "text/csv"
    assert b"realized_gain_usd" in csv.data and b"185" in csv.data
    assert (
        client.delete(
            f"/api/v1/accounting/{report['trades'][-1]['id']}", headers=headers
        ).status_code
        == 204
    )
    assert client.delete(f"/api/v1/accounting/{first_id}", headers=headers).status_code == 204


def test_ledger_validation_temporal_order_precision_and_isolation(client, headers):
    assert trade(client, headers, "sell", "1", "2", "2025-01-01T00:00:00Z").status_code == 422
    assert trade(client, headers, "buy", "0", "0", "2025-01-01T00:00:00Z").status_code == 422
    assert trade(client, headers, "buy", "NaN", "0", "2025-01-01T00:00:00Z").status_code == 422
    assert trade(client, headers, "buy", "1", "0", "2025-01-01T00:00:00").status_code == 422
    assert trade(client, headers, "buy", "1", "0", "2099-01-01T00:00:00Z").status_code == 422
    assert (
        trade(
            client, headers, "buy", "1", "0", "2025-01-01T00:00:00Z", chain_id=11155111
        ).status_code
        == 422
    )
    bought = trade(
        client,
        headers,
        "buy",
        "0.123456789123456789",
        "0.000000000000000001",
        "2025-02-01T00:00:00Z",
    )
    assert bought.json["trades"][0]["quantity"] == "0.123456789123456789"
    assert trade(client, headers, "sell", "0.1", "1", "2025-01-01T00:00:00Z").status_code == 422
    assert (
        trade(client, headers, "sell", "0.1", "1", "2025-03-01T00:00:00Z", "2").status_code == 422
    )
    other = client.post(
        "/api/v1/auth/register",
        json={"email": "p2other@example.com", "password": "another-password-long"},
    )
    other_headers = {"Authorization": f"Bearer {other.json['access_token']}"}
    assert client.get("/api/v1/accounting", headers=other_headers).json["trades"] == []
    assert (
        client.delete(
            f"/api/v1/accounting/{bought.json['trades'][0]['id']}", headers=other_headers
        ).status_code
        == 404
    )
    assert client.get("/api/v1/accounting/export.csv").status_code == 401


def test_live_balances_wrong_network_and_missing_prices_are_explicit(
    app, client, headers, monkeypatch
):
    wallet(client, headers)
    app.config.update(
        ETHEREUM_RPC_URL="https://eth.example",
        POLYGON_RPC_URL="https://polygon.example",
        SEPOLIA_RPC_URL="https://sepolia.example",
    )

    def provider(url, payload=None, headers=None):
        if "coingecko" in url:
            raise ProviderError("rate limited")
        chain_id = 1 if "eth.example" in url else 11155111
        values = {
            "eth_chainId": hex(chain_id),
            "eth_blockNumber": "0x10",
            "eth_getBalance": hex(10**18 + 1),
            "eth_call": "0x0",
        }
        return [{"id": item["id"], "result": values[item["method"]]} for item in payload]

    monkeypatch.setattr("app.chains.fetch_json", provider)
    response = client.get("/api/v1/portfolio?source=live", headers=headers)
    assert response.status_code == 200
    data = response.json
    assert data["simulated"] is False and data["total_is_partial"] is True
    assert len(data["holdings"]) == 2
    assert data["holdings"][0]["quantity"] == "1.000000000000000001"
    assert data["holdings"][0]["price_usd"] is None
    assert data["holdings"][0]["value_usd"] is None
    assert data["holdings"][1]["value_usd"] == "0E-18"
    assert data["networks"][1]["status"] == "unavailable"
    assert "wrong chain" in data["networks"][1]["detail"]
    assert client.get("/api/v1/portfolio?source=bogus", headers=headers).status_code == 422


def test_live_aggregation_prices_and_cache(app, client, headers, monkeypatch):
    wallet(client, headers)
    client.post("/api/v1/wallets", headers=headers, json={"label": "second", "address": TOKEN})
    app.config["ETHEREUM_RPC_URL"] = "https://eth.example"
    calls = []

    def provider(url, payload=None, headers=None):
        calls.append(url)
        if "coingecko" in url:
            return {"ethereum": {"usd": 2500}}
        values = {
            "eth_chainId": "0x1",
            "eth_blockNumber": "0x10",
            "eth_getBalance": hex(10**18),
            "eth_call": "0x0",
        }
        return [{"id": item["id"], "result": values[item["method"]]} for item in reversed(payload)]

    monkeypatch.setattr("app.chains.fetch_json", provider)
    first = client.get("/api/v1/portfolio?source=live", headers=headers).json
    assert Decimal(first["total_value_usd"]) == 5000
    assert first["price_as_of"]
    before = len(calls)
    assert client.get("/api/v1/portfolio?source=live", headers=headers).json == first
    assert len(calls) == before


@pytest.mark.parametrize(
    "amount,code,risk",
    [
        (0, "0x1234", "none"),
        (100, "0x1234", "review"),
        (100, "0x", "high"),
        (2**256 - 1, "0x1234", "high"),
    ],
)
def test_live_allowance_risks_and_sepolia_revoke(
    app, client, headers, monkeypatch, amount, code, risk
):
    owner = wallet(client, headers)
    app.config["SEPOLIA_RPC_URL"] = "https://sepolia.example"

    def provider(url, payload=None, headers=None):
        result = []
        for item in payload:
            method = item["method"]
            if method == "eth_chainId":
                value = "0xaa36a7"
            elif method == "eth_blockNumber":
                value = "0x100"
            elif method == "eth_getCode":
                value = "0x1234" if item["params"][0] == TOKEN else code
            else:
                assert item["params"][0]["data"] == "0xdd62ed3e" + OWNER[2:].zfill(64) + SPENDER[
                    2:
                ].zfill(64)
                value = "0x" + format(amount, "064x")
            result.append({"id": item["id"], "result": value})
        return result

    monkeypatch.setattr("app.chains.fetch_json", provider)
    response = client.post(
        "/api/v1/approvals/check",
        headers=headers,
        json={"wallet_id": owner["id"], "chain_id": 11155111, "token": TOKEN, "spender": SPENDER},
    )
    assert response.status_code == 200
    assert response.json["risk"] == risk and response.json["allowance_raw"] == str(amount)
    transaction = response.json["revoke_transaction"]
    if amount:
        assert transaction["data"] == "0x095ea7b3" + SPENDER[2:].zfill(64) + "0" * 64
        assert transaction["value"] == "0x0" and transaction["from"] == OWNER
    else:
        assert transaction is None


def test_approval_isolation_unavailable_and_unexpected_input(client, headers):
    owner = wallet(client, headers)
    data = {"wallet_id": owner["id"], "chain_id": 1, "token": TOKEN, "spender": SPENDER}
    assert client.post("/api/v1/approvals/check", headers=headers, json=data).status_code == 503
    assert (
        client.post(
            "/api/v1/approvals/check",
            headers=headers,
            json={**data, "rpc_url": "https://attacker.example"},
        ).status_code
        == 422
    )
    other = client.post(
        "/api/v1/auth/register",
        json={"email": "approvals@example.com", "password": "another-long-password"},
    )
    assert (
        client.post(
            "/api/v1/approvals/check",
            headers={"Authorization": f"Bearer {other.json['access_token']}"},
            json=data,
        ).status_code
        == 404
    )


def test_rpc_rejects_duplicate_ids_and_provider_errors(monkeypatch):
    monkeypatch.setattr(
        "app.chains.fetch_json",
        lambda *args: [{"id": 0, "result": "0x1"}, {"id": 0, "result": "0x1"}],
    )
    with pytest.raises(ProviderError):
        rpc_batch("https://rpc.example", [("eth_chainId", []), ("eth_blockNumber", [])])


def test_mainnet_has_no_signing_calldata_and_nonstandard_tokens_fail(
    app, client, headers, monkeypatch
):
    owner = wallet(client, headers)
    app.config["ETHEREUM_RPC_URL"] = "https://eth.example"
    code = "0x1234"

    def provider(url, payload=None, headers=None):
        values = {
            "eth_chainId": "0x1",
            "eth_blockNumber": "0x20",
            "eth_getCode": code,
            "eth_call": "0x" + "f" * 64,
        }
        return [{"id": item["id"], "result": values[item["method"]]} for item in payload]

    monkeypatch.setattr("app.chains.fetch_json", provider)
    data = {"wallet_id": owner["id"], "chain_id": 1, "token": TOKEN, "spender": SPENDER}
    response = client.post("/api/v1/approvals/check", headers=headers, json=data)
    assert response.json["risk"] == "high"
    assert response.json["revoke_transaction"] is None
    code = "0x"
    assert client.post("/api/v1/approvals/check", headers=headers, json=data).status_code == 422
