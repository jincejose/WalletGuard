"""P2 HTTP integration check. --live makes real public RPC/CoinGecko requests."""

import argparse
import json
import subprocess
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:8080")
    parser.add_argument("--restart", action="store_true")
    parser.add_argument("--live", action="store_true")
    args = parser.parse_args()
    token = None

    def request(path, data=None, method=None):
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        req = Request(
            args.base_url.rstrip("/") + path,
            data=json.dumps(data).encode() if data is not None else None,
            headers=headers,
            method=method or ("POST" if data is not None else "GET"),
        )
        with urlopen(req, timeout=60) as response:
            raw = response.read()
            return (
                json.loads(raw)
                if raw
                and "application/json" in response.headers.get("Content-Type", "")
                else raw
            )

    credentials = {
        "email": f"p2-smoke-{uuid.uuid4().hex[:12]}@example.com",
        "password": uuid.uuid4().hex,
    }
    token = request("/api/v1/auth/register", credentials)["access_token"]
    assert request("/api/v1/runtime")["phase"] in ("P2", "P3", "P4", "P5", "P6")
    assert {chain["chain_id"] for chain in request("/api/v1/chains")["chains"]} == {
        1,
        137,
        11155111,
    }
    for side, quantity, total, date, fee in [
        ("buy", "2", "200", "2025-01-01T00:00:00Z", "10"),
        ("buy", "1", "200", "2025-02-01T00:00:00Z", "0"),
        ("sell", "2.5", "500", "2025-03-01T00:00:00Z", "5"),
    ]:
        report = request(
            "/api/v1/accounting",
            {
                "chain_id": 1,
                "side": side,
                "quantity": quantity,
                "total_usd": total,
                "fee_usd": fee,
                "occurred_at": date,
            },
        )
    assert Decimal(report["summary"][0]["realized_gain_usd"]) == 185
    assert Decimal(report["summary"][0]["remaining_cost_usd"]) == 100
    assert b"185" in request("/api/v1/accounting/export.csv")
    print(
        "PASS: MySQL FIFO ledger, fee-aware partial lots and authenticated CSV export"
    )

    if args.restart:
        subprocess.run(
            ["docker", "compose", "restart", "mysql", "mongodb", "redis"],
            cwd=ROOT,
            check=True,
        )
        subprocess.run(["docker", "compose", "restart", "bff"], cwd=ROOT, check=True)
        deadline = time.monotonic() + 180
        while True:
            try:
                if request("/health/ready")["status"] == "ok":
                    break
            except (URLError, TimeoutError, ConnectionError):
                pass
            if time.monotonic() > deadline:
                raise RuntimeError("Compose readiness timed out.")
            time.sleep(2)
        token = request("/api/v1/auth/login", credentials)["access_token"]
        assert request("/api/v1/accounting") == report
        print("PASS: exact ledger values survive real database and BFF restarts")

    def concurrent_sale(day):
        try:
            request(
                "/api/v1/accounting",
                {
                    "chain_id": 1,
                    "side": "sell",
                    "quantity": "0.4",
                    "total_usd": "100",
                    "fee_usd": "0",
                    "occurred_at": f"2025-04-0{day}T00:00:00Z",
                },
            )
            return 201
        except HTTPError as exc:
            return exc.code

    with ThreadPoolExecutor(max_workers=2) as pool:
        statuses = list(pool.map(concurrent_sale, [1, 2]))
    assert sorted(statuses) == [201, 422], statuses
    report = request("/api/v1/accounting")
    assert Decimal(report["summary"][0]["quantity"]) == Decimal("0.1")
    print("PASS: concurrent MySQL ledger writes reject the second overselling sale")
    export = request("/api/v1/tax-exports", {"year": 2025})["data"]
    assert Decimal(export["capital_gain_usd"]) == Decimal(
        report["summary"][0]["realized_gain_usd"]
    )
    assert request(f"/api/v1/tax-exports/{export['export_id']}/erp") == export
    assert b"cost_basis_usd" in request(
        f"/api/v1/tax-exports/{export['export_id']}/csv"
    )
    print("PASS: persisted year-end FIFO tax export and idempotent ERP payload")

    live_error = False
    owned = None
    if args.live:
        token_address = "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2"
        added = request("/api/v1/tokens", {"chain_id": 1, "address": token_address})
        assert added["data"]["decimals"] == 18 and added["data"]["symbol"] == "WETH"
        request(f"/api/v1/tokens/1/{token_address}", method="DELETE")
        owned = request(
            "/api/v1/wallets", {"label": "P2 live smoke", "address": "0x" + "1" * 40}
        )
        snapshot = request("/api/v1/portfolio?source=live")
        assert snapshot["simulated"] is False
        for network in snapshot["networks"]:
            print(
                f"LIVE: {network['chain']}: {network['status']}, block={network['block_number']}; {network['detail']}"
            )
        live_error = any(network["status"] != "ok" for network in snapshot["networks"])
        print(f"LIVE: CoinGecko quote timestamp={snapshot.get('price_as_of')}")
        live_error |= snapshot.get("price_as_of") is None
        live_error |= snapshot.get("total_is_partial", False)
        try:
            approval = request(
                "/api/v1/approvals/check",
                {
                    "wallet_id": owned["id"],
                    "chain_id": 1,
                    "token": "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
                    "spender": "0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2",
                },
            )
            assert approval["revoke_transaction"] is None
            print(
                f"LIVE: Ethereum USDC/Aave allowance read: risk={approval['risk']}, block={approval['block_number']}"
            )
        except URLError:
            live_error = True
            print("LIVE: Ethereum approval provider unavailable")

    for entry in reversed(report["trades"]):
        request(f"/api/v1/accounting/{entry['id']}", method="DELETE")
    if owned:
        request(f"/api/v1/wallets/{owned['id']}", method="DELETE")
    assert request("/api/v1/accounting")["trades"] == []
    print("PASS: cleanup; P2 accounting smoke completed")
    if live_error:
        raise SystemExit(
            "Live providers were partly unavailable; see LIVE results above."
        )


if __name__ == "__main__":
    main()
