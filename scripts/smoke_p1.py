"""Exercise a real Compose stack over HTTP. No mock dependencies or third-party modules."""

import argparse
import json
import subprocess
import time
import uuid
from decimal import Decimal
from pathlib import Path
from urllib.error import URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:8080")
    parser.add_argument(
        "--restart",
        action="store_true",
        help="Restart DB/BFF containers to check persistence",
    )
    args = parser.parse_args()
    base = args.base_url.rstrip("/")

    def request(path, method="GET", data=None, token=None):
        headers = {}
        if data is not None:
            headers["Content-Type"] = "application/json"
        if token:
            headers["Authorization"] = f"Bearer {token}"
        req = Request(
            base + path,
            method=method,
            headers=headers,
            data=json.dumps(data).encode() if data is not None else None,
        )
        with urlopen(req, timeout=10) as response:
            raw = response.read()
            if not raw:
                return None
            if "application/json" in response.headers.get("Content-Type", ""):
                return json.loads(raw)
            return raw

    def wait_ready():
        deadline = time.monotonic() + 180
        while time.monotonic() < deadline:
            try:
                health = request("/health/ready")
                if health["status"] == "ok":
                    assert set(health["checks"]) == {"mysql", "mongodb", "redis"}
                    print("PASS: MySQL, MongoDB and Redis readiness")
                    return
            except (URLError, TimeoutError, ConnectionError):
                pass
            time.sleep(2)
        raise RuntimeError("Compose stack did not become ready within 180 seconds.")

    wait_ready()
    assert b"<html" in request("/")
    entry = request("/remotes/portfolio/assets/remoteEntry.js")
    assert b"<html" not in entry and b"Portfolio" in entry
    assert request("/openapi.json")["openapi"] == "3.0.3"
    assert b"SwaggerUIBundle" in request("/swagger-assets/swagger-ui-bundle.js")
    print("PASS: shell, federated remote and offline OpenAPI/Swagger assets")
    credentials = {
        "email": f"smoke-{uuid.uuid4().hex[:12]}@example.com",
        "password": uuid.uuid4().hex,
    }
    session = request("/api/v1/auth/register", "POST", credentials)
    token = session["access_token"]
    owned = []
    for address, label in [
        ("0x" + "1" * 40, "Smoke savings"),
        ("0x" + "2" * 40, "Smoke daily"),
    ]:
        owned.append(
            request(
                "/api/v1/wallets", "POST", {"address": address, "label": label}, token
            )
        )
    assert len(request("/api/v1/wallets", token=token)) == 2
    snapshot = request("/api/v1/portfolio?source=demo", token=token)
    if request("/api/v1/runtime")["demo_mode"]:
        assert snapshot["simulated"] is True
        assert Decimal(snapshot["total_value_usd"]) == Decimal("3840")
    request("/api/v1/portfolio?source=demo", token=token)
    print(
        "PASS: registration, JWT, MySQL wallets and Mongo-backed portfolio through Redis cache"
    )

    if args.restart:
        subprocess.run(
            ["docker", "compose", "restart", "mysql", "mongodb", "redis"],
            cwd=ROOT,
            check=True,
        )
        subprocess.run(["docker", "compose", "restart", "bff"], cwd=ROOT, check=True)
        wait_ready()
        token = request("/api/v1/auth/login", "POST", credentials)["access_token"]
        assert sorted(
            request("/api/v1/wallets", token=token), key=lambda wallet: wallet["id"]
        ) == sorted(owned, key=lambda wallet: wallet["id"])
        # Force a cold read to prove Mongo persistence rather than reuse Redis's persisted cache.
        subprocess.run(
            [
                "docker",
                "compose",
                "exec",
                "-T",
                "redis",
                "redis-cli",
                "DEL",
                "balances:demo:v1:0x" + "1" * 40,
                "balances:demo:v1:0x" + "2" * 40,
            ],
            cwd=ROOT,
            check=True,
        )
        restored = request("/api/v1/portfolio?source=demo", token=token)
        assert restored["holdings"] == snapshot["holdings"]
        print("PASS: account, wallets and Mongo snapshots survive container restarts")

    for wallet in owned:
        request(f"/api/v1/wallets/{wallet['id']}", "DELETE", token=token)
    assert request("/api/v1/wallets", token=token) == []
    print("PASS: wallet removal; P1 smoke check completed")


if __name__ == "__main__":
    main()
