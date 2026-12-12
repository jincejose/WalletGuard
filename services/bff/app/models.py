import uuid
from datetime import UTC, datetime

from sqlalchemy import UniqueConstraint

from .extensions import db


def identifier():
    return str(uuid.uuid4())


class User(db.Model):
    __tablename__ = "users"

    id = db.Column(db.String(36), primary_key=True, default=identifier)
    email = db.Column(db.String(254), unique=True, nullable=False)
    password_hash = db.Column(db.String(255), nullable=False)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(UTC), nullable=False)


class Wallet(db.Model):
    __tablename__ = "wallets"
    __table_args__ = (UniqueConstraint("user_id", "address", name="uq_wallet_owner_address"),)

    id = db.Column(db.String(36), primary_key=True, default=identifier)
    user_id = db.Column(db.String(36), db.ForeignKey("users.id"), nullable=False, index=True)
    address = db.Column(db.String(42), nullable=False)
    label = db.Column(db.String(80), nullable=False)


class Trade(db.Model):
    __tablename__ = "trades"

    id = db.Column(db.String(36), primary_key=True, default=identifier)
    user_id = db.Column(db.String(36), db.ForeignKey("users.id"), nullable=False, index=True)
    chain_id = db.Column(db.Integer, nullable=False)
    side = db.Column(db.String(4), nullable=False)
    # Exact user-entered decimal strings avoid SQLite float conversion in local tests.
    quantity = db.Column(db.String(60), nullable=False)
    total_usd = db.Column(db.String(60), nullable=False)
    fee_usd = db.Column(db.String(60), nullable=False)
    occurred_at = db.Column(db.DateTime, nullable=False)
    token_address = db.Column(
        db.String(42), nullable=False, default="native", server_default="native"
    )


class WatchedToken(db.Model):
    __tablename__ = "watched_tokens"
    __table_args__ = (UniqueConstraint("user_id", "chain_id", "address", name="uq_token_owner"),)
    id = db.Column(db.String(36), primary_key=True, default=identifier)
    user_id = db.Column(db.String(36), db.ForeignKey("users.id"), nullable=False, index=True)
    chain_id = db.Column(db.Integer, nullable=False)
    address = db.Column(db.String(42), nullable=False)
    symbol = db.Column(db.String(32), nullable=False)
    decimals = db.Column(db.Integer, nullable=False)


class TaxExport(db.Model):
    __tablename__ = "tax_exports"
    id = db.Column(db.String(36), primary_key=True, default=identifier)
    user_id = db.Column(db.String(36), db.ForeignKey("users.id"), nullable=False, index=True)
    year = db.Column(db.Integer, nullable=False)
    payload = db.Column(db.JSON, nullable=False)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(UTC), nullable=False)


class AlertRule(db.Model):
    __tablename__ = "alert_rules"
    id = db.Column(db.String(36), primary_key=True, default=identifier)
    user_id = db.Column(db.String(36), db.ForeignKey("users.id"), nullable=False, index=True)
    kind = db.Column(db.String(32), nullable=False)
    chain_id = db.Column(db.Integer, nullable=False)
    asset = db.Column(db.String(42), nullable=False, default="native")
    threshold = db.Column(db.String(60), nullable=False, default="0")
    enabled = db.Column(db.Boolean, nullable=False, default=True)
    last_matched = db.Column(db.Boolean, nullable=False, default=False)


class Notification(db.Model):
    __tablename__ = "notifications"
    __table_args__ = (UniqueConstraint("rule_id", "event_id", name="uq_notification_event"),)
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    user_id = db.Column(db.String(36), db.ForeignKey("users.id"), nullable=False, index=True)
    rule_id = db.Column(db.String(36), nullable=False)
    event_id = db.Column(db.String(160), nullable=False)
    payload = db.Column(db.JSON, nullable=False)
    read = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(UTC), nullable=False)


class OutboxEvent(db.Model):
    __tablename__ = "outbox_events"
    id = db.Column(db.String(36), primary_key=True, default=identifier)
    topic = db.Column(db.String(100), nullable=False)
    payload = db.Column(db.JSON, nullable=False)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(UTC), nullable=False)


class ProcessedEvent(db.Model):
    __tablename__ = "processed_events"
    id = db.Column(db.String(160), primary_key=True)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(UTC), nullable=False)
