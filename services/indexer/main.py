"""Bounded confirmed-block EVM indexer. Persistent checkpoints and event IDs."""

import json
import os
import time
from decimal import Decimal

from kafka import KafkaProducer
from prometheus_client import Gauge, start_http_server

from app import create_app
from app.chains import (
    CHAINS,
    TOKENS,
    ProviderError,
    market_prices,
    rpc_batch,
    uint,
    verified_rpc,
)
from app.extensions import db
from app.models import Wallet, WatchedToken
from app.portfolio_features import APPROVAL_TOPIC, TRANSFER_TOPIC, check_approval

UP = Gauge("walletguard_rpc_up", "RPC provider reachable", ["chain_id"])
LAG = Gauge("walletguard_block_sync_lag", "Confirmed blocks behind head", ["chain_id"])
LAST = Gauge("walletguard_indexer_last_cycle_timestamp", "Last indexer cycle")


def main():
    app = create_app()
    start_http_server(9102)
    while True:
        try:
            producer = KafkaProducer(
                bootstrap_servers=os.environ["KAFKA_BOOTSTRAP_SERVERS"],
                value_serializer=lambda value: json.dumps(value).encode(),
                acks="all",
                retries=5,
            )
            break
        except Exception:
            time.sleep(5)

    def publish(kind, event):
        topic = {
            "transfer": "walletguard.chain.transfers.v1",
            "approval": "walletguard.chain.approvals.v1",
            "gas": "walletguard.market.gas.v1",
            "price": "walletguard.market.prices.v1",
        }[kind]
        producer.send(
            topic,
            value={"kind": kind, "schema_version": 1, "simulated": False, **event},
        ).get(timeout=15)

    while True:
        with app.app_context():
            wallets = db.session.scalars(db.select(Wallet).order_by(Wallet.id)).all()
            by_address = {wallet.address: wallet for wallet in wallets}
            # Bounded demo deployment; status reports coverage instead of claiming all history.
            addresses = list(by_address)[:100]
            custom_tokens = db.session.scalars(db.select(WatchedToken)).all()
            mongo = app.extensions["mongo_db"]
            for chain_id, chain in CHAINS.items():
                try:
                    url = verified_rpc(chain_id)
                    head, gas = rpc_batch(
                        url, [("eth_blockNumber", []), ("eth_gasPrice", [])]
                    )
                    latest = uint(head)
                    end = max(0, latest - 6)
                    checkpoint = (
                        mongo.indexer_checkpoints.find_one({"_id": chain_id}) or {}
                    )
                    start = max(0, checkpoint.get("next_block", end - 20) - 6)
                    scan_end = min(end, start + 199)
                    UP.labels(str(chain_id)).set(1)
                    publish(
                        "gas",
                        {
                            "id": f"gas:{chain_id}:{int(time.time()) // 30}",
                            "chain_id": chain_id,
                            "gas_gwei": str(Decimal(uint(gas)) / Decimal(10**9)),
                        },
                    )
                    if addresses:
                        balances = rpc_batch(
                            url,
                            [
                                ("eth_getBalance", [address, hex(end)])
                                for address in addresses
                            ],
                        )
                        for address, balance in zip(addresses, balances, strict=True):
                            key = f"{chain_id}:{address}"
                            prior = mongo.native_balances.find_one({"_id": key})
                            quantity = uint(balance)
                            if prior and int(prior["quantity_raw"]) != quantity:
                                publish(
                                    "transfer",
                                    {
                                        "id": f"native:{chain_id}:{address}:{end}",
                                        "chain_id": chain_id,
                                        "owners": [address],
                                        "asset": "native",
                                        "quantity_delta_raw": str(
                                            quantity - int(prior["quantity_raw"])
                                        ),
                                        "block_number": end,
                                        "coverage": "Native balance delta since last sample; may include gas fees, not a decoded transaction.",
                                    },
                                )
                            mongo.native_balances.update_one(
                                {"_id": key},
                                {
                                    "$set": {
                                        "quantity_raw": str(quantity),
                                        "block_number": end,
                                    }
                                },
                                upsert=True,
                            )
                    if addresses and start <= scan_end:
                        owner_topics = [
                            "0x" + address[2:].zfill(64) for address in addresses
                        ]
                        filters = [
                            {"topics": [TRANSFER_TOPIC, owner_topics]},
                            {"topics": [TRANSFER_TOPIC, None, owner_topics]},
                            {"topics": [APPROVAL_TOPIC, owner_topics]},
                        ]
                        unique = {}
                        contracts = sorted(
                            {
                                token["address"]
                                for token in TOKENS
                                if token["chain_id"] == chain_id
                            }
                            | {
                                token.address
                                for token in custom_tokens
                                if token.chain_id == chain_id
                            }
                        )[:50]
                        for filter in filters:
                            filter["address"] = contracts
                            logs = rpc_batch(
                                url,
                                [
                                    (
                                        "eth_getLogs",
                                        [
                                            {
                                                "fromBlock": hex(start),
                                                "toBlock": hex(scan_end),
                                                **filter,
                                            }
                                        ],
                                    )
                                ],
                            )[0]
                            if not isinstance(logs, list) or len(logs) > 5000:
                                raise ProviderError(
                                    "Indexer range too dense; narrow configured scope."
                                )
                            for log in logs:
                                unique[
                                    f"{chain_id}:{log.get('blockHash')}:{log.get('transactionHash')}:{log.get('logIndex')}"
                                ] = log
                        for event_id, log in unique.items():
                            topics = log.get("topics", [])
                            if (
                                log.get("removed")
                                or len(topics) != 3
                                or len(log.get("data", "")) != 66
                            ):
                                continue
                            first, second = (
                                "0x" + topic[-40:].lower() for topic in topics[1:]
                            )
                            kind = (
                                "approval"
                                if topics[0] == APPROVAL_TOPIC
                                else "transfer"
                            )
                            event = {
                                "id": event_id,
                                "chain_id": chain_id,
                                "owners": [first, second],
                                "owner": first,
                                "asset": log["address"].lower(),
                                "quantity_raw": str(uint(log["data"])),
                                "transaction_hash": log["transactionHash"],
                                "block_number": uint(log["blockNumber"]),
                            }
                            if kind == "approval":
                                owner = by_address.get(first)
                                if owner is None:
                                    continue
                                report = check_approval(
                                    owner, chain_id, log["address"].lower(), second
                                )
                                event["risk_score"] = report["risk_score"]
                                event["allowance_raw"] = event["quantity_raw"]
                                event["current_allowance_raw"] = report["allowance_raw"]
                                event["verification_status"] = report["verification_status"]
                                event["blocklisted"] = report["blocklisted"]
                                event["suspicious"] = bool(report["blocklisted"])
                                event["risk_reasons"] = report["reasons"]
                            else:
                                # This catches explicit operator-blocklist matches;
                                # it is not a general-purpose fraud classifier.
                                blocked = {
                                    address.lower()
                                    for address in app.config.get("BLOCKLISTED_CONTRACTS", [])
                                }
                                event["blocklisted"] = second in blocked or event["asset"] in blocked
                                event["suspicious"] = event["blocklisted"]
                            mongo.chain_events.update_one(
                                {"_id": event_id},
                                {
                                    "$set": {
                                        **event,
                                        "kind": kind,
                                        "token": log["address"].lower(),
                                        "spender": second,
                                        "raw": log,
                                    }
                                },
                                upsert=True,
                            )
                            publish(kind, event)
                    mongo.indexer_checkpoints.update_one(
                        {"_id": chain_id},
                        {
                            "$set": {
                                "next_block": scan_end + 1,
                                "head_block": latest,
                                "coverage": "Confirmed ERC-20 Transfer/Approval logs, 100 addresses max; six-block overlap",
                                "updated_at": time.time(),
                            }
                        },
                        upsert=True,
                    )
                    LAG.labels(str(chain_id)).set(max(0, latest - scan_end))
                except Exception as exc:
                    UP.labels(str(chain_id)).set(0)
                    app.logger.warning(
                        "indexer_retry",
                        extra={
                            "data": {
                                "chain_id": chain_id,
                                "error_type": type(exc).__name__,
                            }
                        },
                    )
            try:
                prices = market_prices()["prices"]
                for chain_id, chain in CHAINS.items():
                    if chain["price_id"] in prices:
                        publish(
                            "price",
                            {
                                "id": f"price:{chain_id}:{int(time.time()) // 30}",
                                "chain_id": chain_id,
                                "asset": "native",
                                "price_usd": prices[chain["price_id"]],
                            },
                        )
                for token in TOKENS:
                    if token.get("price_id") in prices:
                        publish(
                            "price",
                            {
                                "id": f"price:{token['chain_id']}:{token['address']}:{int(time.time()) // 30}",
                                "chain_id": token["chain_id"],
                                "asset": token["address"],
                                "price_usd": prices[token["price_id"]],
                            },
                        )
            except Exception:
                app.logger.warning("price_publisher_retry")
            LAST.set(time.time())
        time.sleep(30)


if __name__ == "__main__":
    main()
