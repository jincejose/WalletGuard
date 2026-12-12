"""Verify real Prometheus targets, Grafana provisioning, Loki logs and firing alerts."""

import base64
import json
import os
import time
import uuid
from urllib.parse import urlencode
from urllib.request import Request, urlopen


def get(url, data=None, token=None, auth=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    if auth:
        headers["Authorization"] = "Basic " + base64.b64encode(auth.encode()).decode()
    req = Request(
        url,
        data=json.dumps(data).encode() if data is not None else None,
        headers=headers,
    )
    with urlopen(req, timeout=15) as response:
        return json.load(response)


def main():
    base = "http://127.0.0.1:8080/api/v1"
    token = get(
        base + "/auth/register",
        {
            "email": f"p5-{uuid.uuid4().hex[:10]}@example.com",
            "password": uuid.uuid4().hex,
        },
    )["access_token"]
    targets = get("http://127.0.0.1:9090/api/v1/query?query=up")["data"]["result"]
    assert {row["metric"]["job"] for row in targets if row["value"][1] == "1"} >= {
        "bff",
        "alert-worker",
        "indexer",
        "redpanda",
    }
    print("PASS: all four real Prometheus targets are up")
    assert get("http://127.0.0.1:3000/api/health")["database"] == "ok"
    password = os.environ.get("GRAFANA_PASSWORD", "walletguard-local-demo")
    dashboard = get(
        "http://127.0.0.1:3000/api/dashboards/uid/walletguard", auth="admin:" + password
    )
    assert len(dashboard["dashboard"]["panels"]) >= 7
    print("PASS: provisioned Grafana latency/cache/lag/RPC/logs dashboard")
    get(base + "/demo/monitoring-alert", {"enabled": True}, token)
    try:
        deadline = time.monotonic() + 120
        while time.monotonic() < deadline:
            active = get("http://127.0.0.1:9093/api/v2/alerts")
            if any(
                row["labels"].get("alertname") == "WalletGuardDemoAlert"
                and row["status"]["state"] == "active"
                for row in active
            ):
                break
            time.sleep(3)
        else:
            raise AssertionError("Demo alert did not reach Alertmanager")
        print("PASS: UI/API gauge -> Prometheus rule -> active Alertmanager alert")
        query = urlencode(
            {"query": '{job="walletguard"} |= "monitoring_demo_alert"', "limit": 20}
        )
        while time.monotonic() < deadline:
            logs = get("http://127.0.0.1:3100/loki/api/v1/query_range?" + query)
            if logs["data"]["result"]:
                print("PASS: structured application logs collected into Loki")
                return
            time.sleep(3)
        raise AssertionError("Application log not found in Loki")
    finally:
        get(base + "/demo/monitoring-alert", {"enabled": False}, token)
        print("Monitoring demo alert cleared")


if __name__ == "__main__":
    main()
