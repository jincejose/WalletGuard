import json

import pytest

from app.chains import ProviderError
from app.registry_routes import artifact, local_info, local_rpc

OWNER = "0x" + "a" * 40
SPENDER = "0x" + "b" * 40
CONTRACT = "0x" + "c" * 40
HASH = "0x" + "d" * 64


def test_registry_transactions_are_authenticated_sepolia_only_and_reject_extra_fields(
    client, headers
):
    assert client.get("/api/v1/registry").status_code == 401
    response = client.post(
        "/api/v1/registry/deployment-transaction", headers=headers, json={"owner": OWNER}
    )
    assert response.status_code == 200
    transaction = response.json["data"]
    assert transaction == {
        "from": OWNER,
        "chainId": "0xaa36a7",
        "value": "0x0",
        "data": artifact()["bytecode"],
    }
    assert "to" not in transaction
    assert (
        client.post(
            "/api/v1/registry/deployment-transaction",
            headers=headers,
            json={"owner": OWNER, "signing_secret": "must not be accepted"},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/v1/registry/deployment-transaction",
            headers=headers,
            json={"owner": OWNER, "chain_id": 1},
        ).status_code
        == 422
    )
    assert (
        client.get("/api/v1/registry", headers=headers).json["data"]["sepolia"]["status"]
        == "not_deployed"
    )


def test_deployment_confirmation_policy_encoding_pending_revert_and_tenant_isolation(
    app, client, headers, monkeypatch
):
    compiled = artifact()
    state = {"status": "0x1", "code": compiled["deployedBytecode"], "to": None, "pending": False}
    monkeypatch.setattr(
        "app.registry_routes.verified_rpc",
        lambda chain: (
            "https://rpc.example" if chain == 11155111 else pytest.fail("Unexpected chain")
        ),
    )

    def rpc(url, calls):
        values = {
            "eth_getTransactionReceipt": None
            if state["pending"]
            else {"status": state["status"], "contractAddress": CONTRACT, "blockNumber": "0x10"},
            "eth_getTransactionByHash": {
                "from": OWNER,
                "to": state["to"],
                "input": compiled["bytecode"],
            },
            "eth_getCode": state["code"],
            "eth_call": "0x" + "1".zfill(64),
        }
        return [values[method] for method, _ in calls]

    monkeypatch.setattr("app.registry_routes.rpc_batch", rpc)
    data = {"owner": OWNER, "transaction_hash": HASH}
    state["pending"] = True
    assert (
        client.post("/api/v1/registry/deployments", headers=headers, json=data).json["data"][
            "state"
        ]
        == "pending"
    )
    state.update(pending=False, status="0x0")
    assert (
        client.post("/api/v1/registry/deployments", headers=headers, json=data).json["data"][
            "state"
        ]
        == "reverted"
    )
    state["status"] = "0x1"
    for _ in range(2):
        result = client.post("/api/v1/registry/deployments", headers=headers, json=data)
        assert result.status_code == 200 and result.json["data"]["address"] == CONTRACT
    with app.app_context():
        assert app.extensions["mongo_db"].registry_deployments.count_documents({}) == 1
    policy = client.get(
        f"/api/v1/registry/spender?owner={OWNER}&spender={SPENDER}", headers=headers
    ).json["data"]
    assert policy["blocked"] is True
    transaction = client.post(
        "/api/v1/registry/preference-transaction",
        headers=headers,
        json={"owner": OWNER, "spender": SPENDER, "blocked": True},
    ).json["data"]
    assert transaction["to"] == CONTRACT and transaction["value"] == "0x0"
    assert transaction["data"] == compiled["selectors"]["setSpenderBlocked"] + SPENDER[2:].zfill(
        64
    ) + "1".zfill(64)
    assert (
        client.post(
            "/api/v1/registry/preference-transaction",
            headers=headers,
            json={"owner": OWNER, "spender": "0x" + "0" * 40, "blocked": True},
        ).status_code
        == 422
    )
    other = client.post(
        "/api/v1/auth/register",
        json={"email": "registry-other@example.com", "password": "registry-other-password"},
    ).json
    assert (
        client.get(
            "/api/v1/registry", headers={"Authorization": "Bearer " + other["access_token"]}
        ).json["data"]["sepolia"]["status"]
        == "not_deployed"
    )
    state["to"] = SPENDER
    assert (
        client.post("/api/v1/registry/deployments", headers=headers, json=data).status_code == 422
    )
    state.update(to=None, code="0x00")
    assert (
        client.post("/api/v1/registry/deployments", headers=headers, json=data).status_code == 503
    )


def test_local_manifest_is_verified_against_local_chain_and_cannot_send_transactions(
    app, tmp_path, monkeypatch
):
    path = tmp_path / "31337.json"
    path.write_text(
        json.dumps({"address": CONTRACT, "transaction_hash": HASH, "chain_id": 31337}),
        encoding="utf-8",
    )
    state = {"chain": "0x7a69"}
    with app.app_context():
        app.config.update(
            LOCAL_REGISTRY_DEPLOYMENT_PATH=str(path), LOCAL_EVM_RPC_URL="http://127.0.0.1:8545"
        )
        with pytest.raises(ProviderError, match="read-only"):
            local_rpc("eth_sendTransaction", [])
        monkeypatch.setattr(
            "app.registry_routes.local_rpc",
            lambda method, params: {
                "eth_getCode": artifact()["deployedBytecode"],
                "eth_chainId": state["chain"],
                "eth_getTransactionReceipt": {"status": "0x1", "contractAddress": CONTRACT},
            }[method],
        )
        assert local_info()["status"] == "verified"
        state["chain"] = "0xaa36a7"
        assert local_info()["status"] == "unavailable"


def test_personal_registry_block_influences_live_approval_score(app, client, headers, monkeypatch):
    wallet = client.post(
        "/api/v1/wallets", headers=headers, json={"label": "Owner", "address": OWNER}
    ).json
    monkeypatch.setattr("app.portfolio_features.verified_rpc", lambda chain: "https://rpc.example")
    monkeypatch.setattr(
        "app.portfolio_features.rpc_batch",
        lambda url, calls: [
            {"eth_blockNumber": "0x10", "eth_getCode": "0x1234", "eth_call": "0x" + "1".zfill(64)}[
                method
            ]
            for method, _ in calls
        ],
    )
    monkeypatch.setattr(
        "app.registry_routes.registry_policy",
        lambda user, owner, spender: {"status": "verified", "blocked": True},
    )
    response = client.post(
        "/api/v1/approvals/check",
        headers=headers,
        json={
            "wallet_id": wallet["id"],
            "chain_id": 11155111,
            "token": CONTRACT,
            "spender": SPENDER,
        },
    )
    assert response.status_code == 200
    assert response.json["risk_score"] == 100
    assert response.json["personal_blocklisted"] is True
    assert response.json["registry_check_status"] == "verified"
