from app.extensions import db
from app.models import Notification, OutboxEvent
from app.streaming import evaluate


def test_rules_simulations_notification_isolation_and_sse(app, client, headers):
    rule = client.post(
        "/api/v1/alert-rules",
        headers=headers,
        json={"kind": "gas_below", "chain_id": 1, "threshold": "20"},
    ).json["data"]
    owner = client.get("/api/v1/auth/me", headers=headers).json["id"]
    queued = client.post("/api/v1/demo/simulations/gas-drop", headers=headers).json["data"]
    with app.app_context():
        event = db.session.get(OutboxEvent, queued["event_id"]).payload
        assert event["user_id"] == owner and event["simulated"] is True
        assert len(evaluate(event)) == 1
        assert evaluate(event) == []
        assert db.session.query(Notification).count() == 1
    notification = client.get("/api/v1/notifications", headers=headers).json["data"][0]
    assert client.patch(
        f"/api/v1/notifications/{notification['id']}", headers=headers, json={"read": True}
    ).json["data"]["read"]
    stream = client.get("/api/v1/notifications/stream", headers=headers, buffered=False)
    iterator = iter(stream.response)
    assert b"connected" in next(iterator)
    assert b"event: notification" in next(iterator)
    stream.close()
    other = client.post(
        "/api/v1/auth/register",
        json={"email": "alerts-other@example.com", "password": "another-alert-password"},
    ).json
    other_headers = {"Authorization": "Bearer " + other["access_token"]}
    assert client.get("/api/v1/notifications", headers=other_headers).json["data"] == []
    assert (
        client.delete(f"/api/v1/alert-rules/{rule['id']}", headers=other_headers).status_code == 404
    )
    assert client.get("/api/v1/notifications/stream").status_code == 401
    app.config["DEMO_MODE"] = False
    assert client.post("/api/v1/demo/simulations/gas-drop", headers=headers).status_code == 404


def test_live_threshold_edges_and_rearm(app, client, headers):
    client.post(
        "/api/v1/alert-rules",
        headers=headers,
        json={"kind": "gas_below", "chain_id": 1, "threshold": "20"},
    )
    with app.app_context():
        assert len(evaluate({"id": "one", "kind": "gas", "chain_id": 1, "gas_gwei": "10"})) == 1
        assert evaluate({"id": "two", "kind": "gas", "chain_id": 1, "gas_gwei": "9"}) == []
        assert evaluate({"id": "three", "kind": "gas", "chain_id": 1, "gas_gwei": "30"}) == []
        assert len(evaluate({"id": "four", "kind": "gas", "chain_id": 1, "gas_gwei": "10"})) == 1
