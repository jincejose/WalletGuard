from datetime import datetime
from decimal import Decimal
from types import SimpleNamespace

from app.accounting import enrich_holdings
from app.chains import TOKENS
from app.portfolio_features import contract_verification
from app.streaming import evaluate


def test_moving_weighted_average_requires_quantity_reconciliation():
    trades = [
        SimpleNamespace(
            id=str(index),
            occurred_at=datetime(2025, index, 1),
            chain_id=1,
            token_address="native",
            side=side,
            quantity=quantity,
            total_usd=total,
            fee_usd=fee,
        )
        for index, (side, quantity, total, fee) in enumerate(
            [("buy", "2", "200", "10"), ("buy", "1", "200", "0"), ("sell", "2.5", "500", "5")], 1
        )
    ]
    holdings = [{"chain_id": 1, "quantity": "0.5", "value_usd": "100"}]
    result = enrich_holdings(holdings, trades)[0]
    assert Decimal(result["average_buy_price_usd"]).quantize(Decimal("0.0001")) == Decimal(
        "136.6667"
    )
    assert Decimal(result["net_profit_loss_usd"]).quantize(Decimal("0.0001")) == Decimal("185.0000")
    assert (
        enrich_holdings([{"chain_id": 1, "quantity": "0.6", "value_usd": "120"}], trades)[0][
            "net_profit_loss_usd"
        ]
        is None
    )


def test_asset_ledgers_do_not_spend_another_asset(client, headers):
    token = TOKENS[0]["address"]
    base = {
        "chain_id": 1,
        "side": "buy",
        "quantity": "1",
        "total_usd": "100",
        "occurred_at": "2025-01-01T00:00:00Z",
    }
    assert client.post("/api/v1/accounting", headers=headers, json=base).status_code == 201
    assert (
        client.post(
            "/api/v1/accounting", headers=headers, json={**base, "token_address": token}
        ).status_code
        == 201
    )
    sale = {
        **base,
        "token_address": token,
        "side": "sell",
        "quantity": "2",
        "occurred_at": "2025-02-01T00:00:00Z",
    }
    assert client.post("/api/v1/accounting", headers=headers, json=sale).status_code == 422


def test_verification_unknown_cache_can_be_upgraded_when_key_added(app, monkeypatch):
    with app.app_context():
        app.config["ETHERSCAN_API_KEY"] = ""
        assert contract_verification(1, TOKENS[0]["address"]) == "unknown"
        app.config["ETHERSCAN_API_KEY"] = "test"
        monkeypatch.setattr(
            "app.portfolio_features.fetch_json",
            lambda url: {"status": "1", "result": [{"SourceCode": "contract Sample {}"}]},
        )
        assert contract_verification(1, TOKENS[0]["address"]) == "verified"


def test_transfer_rule_filters_asset(app, client, headers):
    address = TOKENS[0]["address"]
    owner = client.get("/api/v1/auth/me", headers=headers).json["id"]
    response = client.post(
        "/api/v1/alert-rules",
        headers=headers,
        json={"kind": "transfer", "chain_id": 1, "asset": "0x" + address[2:].upper()},
    )
    assert response.json["data"]["asset"] == address
    with app.app_context():
        base = {"kind": "transfer", "chain_id": 1, "user_id": owner, "simulated": True}
        assert evaluate({**base, "id": "native", "asset": "native"}) == []
        assert len(evaluate({**base, "id": "usdc", "asset": address})) == 1
