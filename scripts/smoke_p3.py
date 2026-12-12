"""Real MySQL CDC -> Redpanda -> worker -> authenticated SSE verification."""

import json
import threading
import time
import uuid
from urllib.request import Request, urlopen

BASE = "http://127.0.0.1:8080/api/v1"


def main():
    token = ""

    def request(path, data=None, method=None):
        headers = {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + token,
        }
        req = Request(
            BASE + path,
            data=json.dumps(data).encode() if data is not None else None,
            headers=headers,
            method=method or ("POST" if data is not None else "GET"),
        )
        with urlopen(req, timeout=20) as response:
            raw = response.read()
            return json.loads(raw) if raw else None

    token = request(
        "/auth/register",
        {
            "email": f"p3-{uuid.uuid4().hex[:10]}@example.com",
            "password": uuid.uuid4().hex,
        },
    )["access_token"]
    for kind, threshold in (
        ("gas_below", "20"),
        ("price_below", "1000"),
        ("transfer", "0"),
        ("risky_approval", "60"),
    ):
        request("/alert-rules", {"chain_id": 1, "kind": kind, "threshold": threshold})
    seen = set()
    done = threading.Event()

    def stream():
        req = Request(
            BASE + "/notifications/stream", headers={"Authorization": "Bearer " + token}
        )
        try:
            with urlopen(req, timeout=60) as response:
                while not done.is_set():
                    line = response.readline().decode()
                    if not line:
                        break
                    if line.startswith("data: "):
                        event = json.loads(line[6:])
                        if event.get("simulated"):
                            seen.add(event["event_id"])
        except OSError:
            pass

    thread = threading.Thread(target=stream, daemon=True)
    thread.start()
    ids = {
        request(f"/demo/simulations/{kind}", method="POST")["data"]["event_id"]
        for kind in ("gas-drop", "price-target", "transfer", "risky-approval")
    }
    deadline = time.monotonic() + 120
    while not ids.issubset(seen) and time.monotonic() < deadline:
        time.sleep(1)
    done.set()
    assert ids.issubset(seen), f"SSE missing event IDs: {ids - seen}"
    print(
        "PASS: four simulations traversed real MySQL outbox, Debezium, Redpanda, alert worker and SSE"
    )
    rows = request("/notifications")["data"]
    assert len([row for row in rows if row["event_id"] in ids]) == 4
    request(f"/notifications/{rows[0]['id']}", {"read": True}, "PATCH")
    failed = request("/demo/simulations/failure", method="POST")["data"]["event_id"]
    while time.monotonic() < deadline:
        letters = request("/dead-letters")["data"]
        if any(row["id"] == failed and row["attempts"] == 3 for row in letters):
            print(
                "PASS: failed event retried three times, then delivered to the real dead-letter topic"
            )
            return
        time.sleep(2)
    raise AssertionError("Expected dead-letter event was not observed")


if __name__ == "__main__":
    main()
