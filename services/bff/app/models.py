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
