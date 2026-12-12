from decimal import Decimal

from app.chains import TOKENS
from app.portfolio_features import APPROVAL_TOPIC
from app.seed import seed_demo


def test_default_live_offline_approvals_and_gas(app, client, headers):
    assert client.get("/api/v1/portfolio", headers=headers).json["simulated"] is False
    with app.app_context():
        seed_demo()
    wallet = client.post(
        "/api/v1/wallets", headers=headers, json={"label": "Fixture", "address": "0x" + "1" * 40}
    ).json
    data = client.post(
        "/api/v1/approvals/discover",
        headers=headers,
        json={"wallet_id": wallet["id"], "chain_id": 1, "source": "demo"},
    ).json["data"]
    assert data["approvals"][0]["risk_score"] == 85
    assert data["approvals"][0]["revoke_transaction"] is None
    assert client.get("/api/v1/gas?source=demo", headers=headers).json["data"]["simulated"]


def test_event_discovery_confirms_current_allowance(app, client, headers, monkeypatch):
    owner, spender, token = "0x" + "a" * 40, "0x" + "b" * 40, TOKENS[0]["address"]
    wallet = client.post(
        "/api/v1/wallets", headers=headers, json={"label": "Owner", "address": owner}
    ).json
    app.config.update(ETHEREUM_RPC_URL="https://rpc.example", BLOCKLISTED_CONTRACTS=[spender])

    def provider(url, payload=None, headers=None):
        result = []
        for item in payload:
            method = item["method"]
            value = {
                "eth_chainId": "0x1",
                "eth_blockNumber": "0x1000",
                "eth_getCode": "0x1234",
                "eth_call": "0x" + "f" * 64,
            }.get(method)
            if method == "eth_getLogs":
                assert item["params"][0]["topics"] == [APPROVAL_TOPIC, "0x" + owner[2:].zfill(64)]
                value = [
                    {
                        "address": token,
                        "topics": [
                            APPROVAL_TOPIC,
                            "0x" + owner[2:].zfill(64),
                            "0x" + spender[2:].zfill(64),
                        ],
                        "data": "0x" + "f" * 64,
                        "blockNumber": "0xff0",
                        "blockHash": "0xabc",
                        "transactionHash": "0xdef",
                        "logIndex": "0x0",
                    }
                ]
            result.append({"id": item["id"], "result": value})
        return result

    monkeypatch.setattr("app.chains.fetch_json", provider)
    data = client.post(
        "/api/v1/approvals/discover",
        headers=headers,
        json={"wallet_id": wallet["id"], "chain_id": 1},
    ).json["data"]
    assert data["approvals"][0]["risk_score"] == 100
    assert data["approvals"][0]["blocklisted"] is True
    assert data["to_block"] == 4090
    assert (
        client.post(
            "/api/v1/approvals/discover",
            headers=headers,
            json={"wallet_id": wallet["id"], "chain_id": 1, "from_block": 0},
        ).status_code
        == 422
    )


def test_year_export_uses_earlier_acquisitions_and_is_immutable(client, headers):
    def trade(side, year, total):
        return client.post(
            "/api/v1/accounting",
            headers=headers,
            json={
                "chain_id": 1,
                "side": side,
                "quantity": "1",
                "total_usd": total,
                "occurred_at": f"{year}-01-01T00:00:00Z",
            },
        )

    assert trade("buy", 2023, "100").status_code == 201
    assert trade("sell", 2024, "150").status_code == 201
    report = client.post("/api/v1/tax-exports", headers=headers, json={"year": 2024}).json["data"]
    assert Decimal(report["capital_gain_usd"]) == 50
    assert len(report["disposals"]) == 1
    export_id = report["export_id"]
    assert client.get(f"/api/v1/tax-exports/{export_id}/erp", headers=headers).json == report
    assert b"2024-01-01" in client.get(f"/api/v1/tax-exports/{export_id}/csv", headers=headers).data
    other = client.post(
        "/api/v1/auth/register",
        json={"email": "taxother@example.com", "password": "tax-other-password!"},
    ).json
    assert (
        client.get(
            f"/api/v1/tax-exports/{export_id}/erp",
            headers={"Authorization": "Bearer " + other["access_token"]},
        ).status_code
        == 404
    )
