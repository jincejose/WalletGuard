"""Bounded event discovery and exact asset metadata. Coverage is always explicit."""

from datetime import UTC, datetime, timedelta
from urllib.parse import urlencode

from flask import current_app

from .cache import cached
from .chains import TOKENS, ProviderError, fetch_json, rpc_batch, uint, verified_rpc
from .extensions import db
from .models import WatchedToken

APPROVAL_TOPIC = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925"
TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"


def tokens_for(user_id):
    result = {(token["chain_id"], token["address"]): dict(token) for token in TOKENS}
    for token in db.session.scalars(db.select(WatchedToken).filter_by(user_id=user_id)):
        result.setdefault(
            (token.chain_id, token.address),
            {
                "chain_id": token.chain_id,
                "address": token.address,
                "symbol": token.symbol,
                "decimals": token.decimals,
                "price_id": None,
                "custom": True,
            },
        )
    return list(result.values())


def contract_verification(chain_id, address):
    collection = current_app.extensions["mongo_db"].contract_metadata
    key = {"chain_id": chain_id, "address": address}
    existing = collection.find_one(key)
    now = datetime.now(UTC)
    api_key = current_app.config.get("ETHERSCAN_API_KEY", "")
    if existing and existing.get("checked_at", "") > (now - timedelta(hours=6)).isoformat():
        if existing.get("verification_status") != "unknown" or not api_key:
            return existing.get("verification_status", "unknown")
    status = "unknown"
    if api_key:
        try:
            result = fetch_json(
                "https://api.etherscan.io/v2/api?"
                + urlencode(
                    {
                        "chainid": chain_id,
                        "module": "contract",
                        "action": "getsourcecode",
                        "address": address,
                        "apikey": api_key,
                    }
                )
            )
            if result.get("status") == "1" and isinstance(result.get("result"), list):
                status = "verified" if result["result"][0].get("SourceCode") else "unverified"
        except (ProviderError, KeyError, IndexError, TypeError):
            pass
    collection.update_one(
        key,
        {"$set": {**key, "verification_status": status, "checked_at": now.isoformat()}},
        upsert=True,
    )
    return status


def risk_details(chain_id, spender, amount, spender_code, simulated=False):
    blocked = spender.lower() in current_app.config.get("BLOCKLISTED_CONTRACTS", [])
    verification = "unverified" if simulated else contract_verification(chain_id, spender)
    score = 0
    reasons = []
    if blocked:
        score = 100
        reasons.append("Spender appears on the configured operator blocklist.")
    if amount:
        score = max(score, 10)
        reasons.append("Spender can transfer tokens up to this allowance.")
        if amount >= 2**255:
            score += 50
            reasons.append("Unlimited or extremely large allowance.")
        if spender_code in ("0x", "0x0", "0x00"):
            score += 50
            reasons.append("Spender has no contract bytecode at the sampled block.")
        if verification != "verified":
            score += 25 if verification == "unverified" else 15
            reasons.append(
                "Contract source is unverified."
                if verification == "unverified"
                else "Contract verification unavailable; configure an Etherscan API key."
            )
    elif blocked:
        reasons.append(
            "The spender is blocked even though this token currently has no allowance. "
            "Do not grant it a new allowance."
        )
    elif verification == "unverified":
        score = 25
        reasons.append(
            "Spender source is unverified. Review it carefully before granting a new allowance."
        )
    elif verification != "verified":
        score = 15
        reasons.append(
            "Spender source verification is unavailable. Confirm it before "
            "granting a new allowance."
        )
    else:
        reasons.append(
            "No current allowance for this exact pair. Other permissions are outside this check."
        )
    score = min(score, 100)
    return {
        "risk_score": score,
        "risk": "high" if score >= 60 else "review" if score > 0 else "none",
        "reasons": reasons,
        "verification_status": verification,
        "blocklisted": blocked,
        "simulated": simulated,
    }


def demo_approvals(wallet):
    if wallet.address not in ("0x" + "1" * 40, "0x" + "2" * 40):
        return []
    return [
        {
            "chain_id": 11155111,
            "owner": wallet.address,
            "token": TOKENS[2]["address"],
            "spender": "0x" + "d" * 40,
            "allowance_raw": str(2**256 - 1),
            "risk_score": 85,
            "risk": "high",
            "reasons": ["Simulated unlimited approval.", "Simulated unverified spender."],
            "verification_status": "unverified",
            "blocklisted": False,
            "simulated": True,
            "block_number": 0,
            "checked_at": datetime.now(UTC).isoformat(),
            "revoke_transaction": None,
            "coverage": "Offline fixture; cannot be submitted as a real transaction.",
        }
    ]


def check_approval(wallet, chain_id, token, spender):
    url = verified_rpc(chain_id)
    block = rpc_batch(url, [("eth_blockNumber", [])])[0]
    block_number = uint(block)
    token_code, spender_code, allowance = rpc_batch(
        url,
        [
            ("eth_getCode", [token, block]),
            ("eth_getCode", [spender, block]),
            (
                "eth_call",
                [
                    {
                        "to": token,
                        "data": "0xdd62ed3e" + wallet.address[2:].zfill(64) + spender[2:].zfill(64),
                    },
                    block,
                ],
            ),
        ],
    )
    if token_code in ("0x", "0x0", "0x00"):
        raise ValueError("Token address has no contract code on this network.")
    if not isinstance(allowance, str) or len(allowance) != 66:
        raise ValueError("Contract did not return a standard ERC-20 allowance.")
    amount = uint(allowance)
    transaction = None
    if chain_id == 11155111 and amount:
        transaction = {
            "from": wallet.address,
            "to": token,
            "chainId": hex(chain_id),
            "value": "0x0",
            "data": "0x095ea7b3" + spender[2:].zfill(64) + "0" * 64,
        }
    result = {
        "chain_id": chain_id,
        "owner": wallet.address,
        "token": token,
        "spender": spender,
        "allowance_raw": str(amount),
        **risk_details(chain_id, spender, amount, spender_code),
        "block_number": block_number,
        "checked_at": datetime.now(UTC).isoformat(),
        "revoke_transaction": transaction,
        "coverage": (
            "Current ERC-20 allowance for one pair. Not NFT, Permit2 or signed-permit "
            "coverage; zero allowance is not a safety guarantee."
        ),
    }
    if chain_id == 11155111:
        from .registry_routes import registry_policy

        try:
            policy = registry_policy(wallet.user_id, wallet.address, spender)
        except ProviderError:
            policy = {"status": "unavailable", "blocked": None}
        result["registry_check_status"] = policy["status"]
        result["personal_blocklisted"] = policy["blocked"] is True
        if policy["blocked"]:
            result.update(risk_score=100, risk="high", blocklisted=True)
            result["reasons"].append(
                "The wallet owner blocked this spender in WalletGuardRegistry on Sepolia. "
                "Do not grant it a new allowance."
            )
        elif policy["status"] == "unavailable":
            result["reasons"].append(
                "Custom registry preference could not be confirmed; review its status separately."
            )
    return result


def discover(wallet, chain_id, from_block=None):
    url = verified_rpc(chain_id)
    latest = uint(rpc_batch(url, [("eth_blockNumber", [])])[0])
    end = max(0, latest - 6)
    start = from_block if from_block is not None else max(0, end - 499)
    if start > end or end - start >= 2000:
        raise ValueError("Choose a finalized range of at most 2000 blocks.")
    logs = []
    contracts = [
        token["address"] for token in tokens_for(wallet.user_id) if token["chain_id"] == chain_id
    ]
    for first in range(start, end + 1, 500):
        batch = rpc_batch(
            url,
            [
                (
                    "eth_getLogs",
                    [
                        {
                            "fromBlock": hex(first),
                            "toBlock": hex(min(first + 499, end)),
                            "topics": [APPROVAL_TOPIC, "0x" + wallet.address[2:].zfill(64)],
                            "address": contracts,
                        }
                    ],
                )
            ],
        )[0]
        if not isinstance(batch, list) or len(batch) > 5000:
            raise ProviderError("Approval event result exceeds the supported batch size.")
        logs.extend(batch)
    pairs = {}
    collection = current_app.extensions["mongo_db"].chain_events
    for log in logs:
        topics = log.get("topics", [])
        if log.get("removed") or len(topics) != 3 or len(log.get("data", "")) != 66:
            continue
        token = log.get("address", "").lower()
        spender = "0x" + topics[2][-40:].lower()
        if len(token) != 42:
            continue
        pairs[(token, spender)] = True
        event_id = (
            f"{chain_id}:{log.get('blockHash')}:{log.get('transactionHash')}:{log.get('logIndex')}"
        )
        collection.update_one(
            {"_id": event_id},
            {
                "$set": {
                    "owner": wallet.address,
                    "chain_id": chain_id,
                    "kind": "approval",
                    "token": token,
                    "spender": spender,
                    "block_number": uint(log["blockNumber"]),
                    "raw": log,
                }
            },
            upsert=True,
        )
    # Keep previously discovered pairs; every displayed allowance is checked again now.
    for event in collection.find(
        {"owner": wallet.address, "chain_id": chain_id, "kind": "approval"}
    ).limit(100):
        pairs[(event["token"], event["spender"])] = True
    return list(pairs)[:20], {
        "from_block": start,
        "to_block": end,
        "head_block": latest,
        "next_block": end + 1,
        "candidate_pairs": len(pairs),
        "truncated": len(pairs) > 20,
        "coverage": (
            "Bounded catalog/watched-token Approval scan plus previous pairs; allowance "
            "confirmed live. Not a full-history audit. Six-block confirmation delay; "
            "rerun overlapping ranges after a reorg."
        ),
    }


def gas_snapshot(source):
    if source == "demo":
        return {
            "simulated": True,
            "networks": [
                {"chain_id": chain, "gas_gwei": "12" if chain == 1 else "30", "status": "ok"}
                for chain in (1, 137, 11155111)
            ],
        }

    def load():
        rows = []
        for chain in (1, 137, 11155111):
            try:
                url = verified_rpc(chain)
                value = uint(rpc_batch(url, [("eth_gasPrice", [])])[0])
                rows.append(
                    {"chain_id": chain, "gas_gwei": str(value / 1_000_000_000), "status": "ok"}
                )
            except ProviderError:
                rows.append({"chain_id": chain, "gas_gwei": None, "status": "unavailable"})
        return {"simulated": False, "networks": rows, "as_of": datetime.now(UTC).isoformat()}

    return cached("gas", "gas:live:v1", load, ttl=15)
