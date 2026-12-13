from decimal import Decimal

from redis.exceptions import ConnectionError as RedisConnectionError

from app import create_app
from app.extensions import db
from app.models import User
from app.seed import DEMO_ADDRESSES, seed_demo

ADDRESS = "0x" + "aB" * 20


def test_auth_validation_hashing_login_refresh(client, app, credentials):
    assert client.get("/api/v1/wallets").status_code == 401
    assert client.post("/api/v1/auth/register", json={"email": "bad"}).status_code == 422
    response = client.post("/api/v1/auth/register", json=credentials)
    assert response.status_code == 201
    assert "password" not in response.json["user"]
    with app.app_context():
        user = db.session.scalar(db.select(User))
        assert user.password_hash != credentials["password"]
        assert user.password_hash.startswith("scrypt:")
    assert client.post("/api/v1/auth/register", json=credentials).status_code == 409
    assert (
        client.post("/api/v1/auth/login", json={**credentials, "password": "wrong"}).status_code
        == 401
    )
    login = client.post("/api/v1/auth/login", json=credentials)
    assert login.status_code == 200
    assert (
        client.get(
            "/api/v1/auth/me", headers={"Authorization": f"Bearer {login.json['access_token']}"}
        ).json["email"]
        == credentials["email"]
    )
    refreshed = client.post(
        "/api/v1/auth/refresh", headers={"Authorization": f"Bearer {login.json['refresh_token']}"}
    )
    assert refreshed.status_code == 200
    assert (
        client.get(
            "/api/v1/wallets", headers={"Authorization": f"Bearer {login.json['refresh_token']}"}
        ).status_code
        == 422
    )


def test_wallet_crud_validation_and_tenant_isolation(client, headers):
    assert (
        client.post(
            "/api/v1/wallets", headers=headers, json={"label": "Wallet", "address": "invalid"}
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/v1/wallets", headers=headers, json={"label": "   ", "address": ADDRESS}
        ).status_code
        == 422
    )
    created = client.post(
        "/api/v1/wallets", headers=headers, json={"label": "My wallet", "address": ADDRESS}
    )
    assert created.status_code == 201
    wallet_id = created.json["id"]
    assert created.json["address"] == ADDRESS.lower()
    assert (
        client.post(
            "/api/v1/wallets",
            headers=headers,
            json={"label": "Duplicate", "address": ADDRESS.lower()},
        ).status_code
        == 409
    )
    assert len(client.get("/api/v1/wallets", headers=headers).json) == 1
    other = client.post(
        "/api/v1/auth/register",
        json={"email": "other@example.com", "password": "another-app-password!"},
    )
    other_headers = {"Authorization": f"Bearer {other.json['access_token']}"}
    assert client.get("/api/v1/wallets", headers=other_headers).json == []
    assert client.get("/api/v1/portfolio", headers=other_headers).json["wallets"] == []
    assert client.delete(f"/api/v1/wallets/{wallet_id}", headers=other_headers).status_code == 404
    assert client.delete(f"/api/v1/wallets/{wallet_id}", headers=headers).status_code == 204
    assert client.get("/api/v1/wallets", headers=headers).json == []


def test_seed_aggregation_cache_and_immediate_membership_changes(app, client, caplog):
    with app.app_context():
        seed_demo()
        seed_demo()
    login = client.post(
        "/api/v1/auth/login",
        json={"email": "demo@walletguard.local", "password": "WalletGuard-Demo-2026!"},
    )
    headers = {"Authorization": f"Bearer {login.json['access_token']}"}
    first = client.get("/api/v1/portfolio?source=demo", headers=headers)
    assert first.status_code == 200
    assert first.json["simulated"] is True
    assert len(first.json["wallets"]) == 4
    assert len(first.json["wallet_breakdown"]) == 4
    accounting = client.get("/api/v1/accounting", headers=headers).json
    assert len(accounting["trades"]) == 3
    assert accounting["trades"][-1]["realized_gain_usd"] == "1962.5"
    assert Decimal(first.json["total_value_usd"]) == Decimal("6852")
    assert sum(
        Decimal(wallet["total_value_usd"]) for wallet in first.json["wallet_breakdown"]
    ) == Decimal("6852")
    assert {entry["chain_id"] for entry in first.json["holdings"]} == {1, 137, 11155111}
    assert (
        client.get("/api/v1/portfolio?source=demo", headers=headers).json["holdings"]
        == first.json["holdings"]
    )
    assert any(getattr(record, "data", {}).get("result") == "miss" for record in caplog.records)
    assert any(getattr(record, "data", {}).get("result") == "hit" for record in caplog.records)
    assert 0 < app.extensions["redis"].ttl(f"balances:demo:v1:{DEMO_ADDRESSES[0]}") <= 20
    client.delete(f"/api/v1/wallets/{first.json['wallets'][0]['id']}", headers=headers)
    assert len(client.get("/api/v1/portfolio?source=demo", headers=headers).json["wallets"]) == 3
    assert (
        Decimal(
            client.get("/api/v1/portfolio?source=demo", headers=headers).json["total_value_usd"]
        )
        < 6852
    )


def test_cache_outage_falls_back_to_mongo(app, client, headers, monkeypatch):
    client.post("/api/v1/wallets", headers=headers, json={"label": "Empty", "address": ADDRESS})

    def unavailable(*args, **kwargs):
        raise RedisConnectionError("test outage")

    monkeypatch.setattr(app.extensions["redis"], "get", unavailable)
    monkeypatch.setattr(app.extensions["redis"], "setex", unavailable)
    assert client.get("/api/v1/portfolio", headers=headers).status_code == 200
    assert client.get("/health/ready").json["checks"]["redis"] == "ok"


def test_readiness_failure_is_reported(app, client, monkeypatch):
    def unavailable():
        raise RedisConnectionError("test outage")

    monkeypatch.setattr(app.extensions["redis"], "ping", unavailable)
    response = client.get("/health/ready")
    assert response.status_code == 503
    assert response.json["checks"]["redis"] == "unavailable"


def test_openapi_offline_swagger_metrics_and_correlation(client, headers):
    spec = client.get("/openapi.json")
    assert spec.status_code == 200
    assert spec.json["security"] == [{"bearerAuth": []}]
    assert spec.json["paths"]["/api/v1/auth/login"]["post"]["security"] == []
    assert client.get("/docs").status_code == 200
    assert client.get("/swagger-assets/swagger-ui-bundle.js").status_code == 200
    assert client.get("/health/ready").status_code == 200
    response = client.get("/api/v1/wallets", headers=headers)
    assert response.headers["X-Correlation-ID"]
    assert response.headers["Cache-Control"] == "no-store"
    invalid = client.get("/api/v1/wallets", headers={"Authorization": "Bearer invalid"})
    assert invalid.json["correlation_id"] == invalid.headers["X-Correlation-ID"]
    assert b"walletguard_http_request_seconds" in client.get("/metrics").data


def test_unknown_addresses_and_live_mode_never_invent_balances(app, client, headers):
    client.post("/api/v1/wallets", headers=headers, json={"label": "Unknown", "address": ADDRESS})
    assert client.get("/api/v1/portfolio", headers=headers).json["holdings"] == []
    unavailable = client.get("/api/v1/portfolio", headers=headers).json
    assert unavailable["wallet_breakdown"][0]["total_value_usd"] is None
    assert unavailable["wallet_breakdown"][0]["total_is_partial"] is True
    app.config["DEMO_MODE"] = False
    response = client.get("/api/v1/portfolio", headers=headers)
    assert response.json["simulated"] is False
    assert response.json["holdings"] == []
    assert "unavailable" in response.json["coverage"]


def test_reject_unexpected_secret_fields(client, headers):
    response = client.post(
        "/api/v1/wallets",
        headers=headers,
        json={
            "label": "Invalid input",
            "address": ADDRESS,
            "signing_secret": "must never be accepted",
        },
    )
    assert response.status_code == 422


def test_container_seed_cli_is_idempotent_and_disabled_outside_demo(app):
    runner = app.test_cli_runner()
    first = runner.invoke(args=["seed-demo"])
    assert first.exit_code == 0, first.output
    assert runner.invoke(args=["seed-demo"]).exit_code == 0
    with app.app_context():
        assert db.session.query(User).count() == 1
    app.config["DEMO_MODE"] = False
    skipped = runner.invoke(args=["seed-demo"])
    assert skipped.exit_code == 0
    assert "skipped" in skipped.output


def test_wallet_persists_across_app_recreation(app, client, credentials, headers):
    created = client.post(
        "/api/v1/wallets", headers=headers, json={"label": "Persistent", "address": ADDRESS}
    )
    with app.app_context():
        db.session.remove()
        db.engine.dispose()
    recreated = create_app(dict(app.config))
    assert recreated.test_cli_runner().invoke(args=["db", "upgrade"]).exit_code == 0
    restarted_client = recreated.test_client()
    login = restarted_client.post("/api/v1/auth/login", json=credentials)
    response = restarted_client.get(
        "/api/v1/wallets", headers={"Authorization": f"Bearer {login.json['access_token']}"}
    )
    assert response.json == [created.json]
    with recreated.app_context():
        db.session.remove()
        db.engine.dispose()


def test_mysql_migration_compiles_offline(app):
    config = dict(app.config)
    config["SQLALCHEMY_DATABASE_URI"] = "mysql+pymysql://test:test@localhost/walletguard"
    mysql_app = create_app(config)
    result = mysql_app.test_cli_runner().invoke(args=["db", "upgrade", "--sql"])
    assert result.exit_code == 0, result.output
    assert "CREATE TABLE users" in result.output
    assert "CREATE TABLE wallets" in result.output
    assert "uq_wallet_owner_address" in result.output
