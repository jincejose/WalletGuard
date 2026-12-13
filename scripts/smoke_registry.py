"""Verify the real local registry through the authenticated BFF; never sign publicly."""

import argparse
import json
import subprocess
import time
import uuid
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:8080")
    parser.add_argument("--restart", action="store_true")
    args = parser.parse_args()
    token = ""

    def request(path, data=None):
        req = Request(
            args.base_url.rstrip("/") + "/api/v1" + path,
            data=json.dumps(data).encode() if data is not None else None,
            headers={
                "Content-Type": "application/json",
                "Authorization": "Bearer " + token,
            },
        )
        with urlopen(req, timeout=20) as response:
            return json.load(response)

    token = request(
        "/auth/register",
        {
            "email": f"registry-smoke-{uuid.uuid4().hex[:12]}@example.com",
            "password": uuid.uuid4().hex,
        },
    )["access_token"]
    info = request("/registry")["data"]
    assert (
        info["local"]["status"] == "verified" and info["local"]["chain_id"] == 31337
    ), info["local"]
    print("PASS: BFF verified the real local deployment receipt and runtime bytecode")
    print("LOCAL address:", info["local"]["address"])
    print("LOCAL transaction:", info["local"]["transaction_hash"])
    if args.restart:
        subprocess.run(
            ["docker", "compose", "restart", "walletguard-chain"], cwd=ROOT, check=True
        )
        time.sleep(3)
        restored = request("/registry")["data"]["local"]
        assert restored["status"] == "verified", restored
        assert restored["address"] == info["local"]["address"]
        print("PASS: the same deployed local contract survives a node restart")
    prepared = request("/registry/deployment-transaction", {"owner": "0x" + "4" * 40})[
        "data"
    ]
    assert (
        prepared["chainId"] == "0xaa36a7"
        and prepared["value"] == "0x0"
        and "to" not in prepared
    )
    assert prepared["data"].startswith("0x") and len(prepared["data"]) > 100
    print("PASS: Sepolia creation transaction prepared only, not signed or sent")
    print("PUBLIC SEPOLIA status:", info["sepolia"]["status"])


if __name__ == "__main__":
    main()
