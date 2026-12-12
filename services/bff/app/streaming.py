"""Durable event evaluation shared by the worker and meaningful unit tests."""

from datetime import UTC, datetime
from decimal import Decimal

from .extensions import db
from .models import AlertRule, Notification, OutboxEvent, ProcessedEvent, Wallet, identifier

TOPICS = {
    "gas": "walletguard.market.gas.v1",
    "price": "walletguard.market.prices.v1",
    "transfer": "walletguard.chain.transfers.v1",
    "approval": "walletguard.chain.approvals.v1",
    "failure": "walletguard.retry.v1",
    "tax": "walletguard.tax.exports.v1",
}


def enqueue(kind, data, user_id=None, simulated=False):
    event_id = identifier()
    event = {
        "id": event_id,
        "schema_version": 1,
        "kind": kind,
        "user_id": user_id,
        "simulated": simulated,
        "occurred_at": datetime.now(UTC).isoformat(),
        **data,
    }
    db.session.add(OutboxEvent(id=event_id, topic=TOPICS[kind], payload=event))
    return event


def notification_dict(row):
    return {"id": row.id, "read": row.read, "created_at": row.created_at.isoformat(), **row.payload}


def evaluate(event):
    if event.get("kind") == "failure":
        raise ValueError("Intentional demo failure for retry/dead-letter verification")
    event_id = event.get("id")
    if not isinstance(event_id, str) or len(event_id) > 160:
        raise ValueError("Invalid event ID")
    if db.session.get(ProcessedEvent, event_id):
        return []
    rules = db.session.scalars(
        db.select(AlertRule).filter_by(chain_id=event.get("chain_id"), enabled=True)
    ).all()
    triggered = []
    for rule in rules:
        if event.get("user_id") and rule.user_id != event["user_id"]:
            continue
        kind = event.get("kind")
        if kind in ("transfer", "approval") and not event.get("simulated"):
            owners = event.get("owners", [event.get("owner")])
            if not db.session.scalar(
                db.select(Wallet.id).where(
                    Wallet.user_id == rule.user_id, Wallet.address.in_(owners)
                )
            ):
                continue
        matched = False
        if kind == "gas" and rule.kind == "gas_below":
            matched = Decimal(event["gas_gwei"]) < Decimal(rule.threshold)
        elif (
            kind == "price"
            and rule.kind in ("price_above", "price_below")
            and rule.asset == event.get("asset", "native")
        ):
            price = Decimal(event["price_usd"])
            matched = (
                price > Decimal(rule.threshold)
                if rule.kind == "price_above"
                else price < Decimal(rule.threshold)
            )
        elif (
            kind == "transfer"
            and rule.kind == "transfer"
            and rule.asset == event.get("asset", "native")
        ):
            matched = True
        elif (
            kind == "approval"
            and rule.kind == "risky_approval"
            and rule.asset in ("native", event.get("asset"))
        ):
            matched = int(event["risk_score"]) >= Decimal(rule.threshold)
        else:
            continue
        edge = kind in ("gas", "price") and not event.get("simulated")
        if matched and not (edge and rule.last_matched):
            payload = {
                "event_id": event_id,
                "kind": kind,
                "chain_id": rule.chain_id,
                "simulated": event.get("simulated", False),
                "message": (
                    f"{'Simulated ' if event.get('simulated') else ''}"
                    f"{rule.kind.replace('_', ' ')} alert on chain {rule.chain_id}"
                ),
                "details": event,
            }
            db.session.add(
                Notification(
                    user_id=rule.user_id, rule_id=rule.id, event_id=event_id, payload=payload
                )
            )
            triggered.append(payload)
        if edge:
            rule.last_matched = matched
    db.session.add(ProcessedEvent(id=event_id))
    db.session.commit()
    return triggered
