import os
from datetime import datetime

import click
from flask import current_app
from flask.cli import with_appcontext
from werkzeug.security import generate_password_hash

from .extensions import db
from .models import AlertRule, Trade, User, Wallet

DEMO_ADDRESSES = ["0x" + digit * 40 for digit in ("1", "2", "3", "4")]
DEMO_WALLET_LABELS = ["Demo savings", "Demo daily", "Demo trading", "Demo reserve"]


@click.command("seed-demo")
@with_appcontext
def seed_demo_command():
    """Idempotently create a demo account and synthetic public-address fixtures."""
    if not current_app.config["DEMO_MODE"]:
        click.echo("Demo mode disabled; seed skipped.")
        return
    seed_demo()
    click.echo("Demo account and synthetic snapshots are ready.")


def seed_demo():
    email = os.environ.get("DEMO_EMAIL", "demo@walletguard.local").lower()
    user = db.session.scalar(db.select(User).filter_by(email=email))
    if not user:
        user = User(
            email=email,
            password_hash=generate_password_hash(
                os.environ.get("DEMO_PASSWORD", "WalletGuard-Demo-2026!")
            ),
        )
        db.session.add(user)
        db.session.flush()
        for address, label in zip(DEMO_ADDRESSES, DEMO_WALLET_LABELS, strict=True):
            db.session.add(Wallet(user_id=user.id, address=address, label=label))
    db.session.commit()
    mongo = current_app.extensions["mongo_db"]
    mongo.balance_snapshots.create_index("address", unique=True)
    mongo.contract_metadata.create_index([("chain_id", 1), ("address", 1)], unique=True)
    if not mongo.demo_seed_state.find_one({"_id": "demo-four-wallets-v1"}):
        for address, label in zip(DEMO_ADDRESSES[2:], DEMO_WALLET_LABELS[2:], strict=True):
            if not db.session.scalar(
                db.select(Wallet.id).filter_by(user_id=user.id, address=address)
            ):
                db.session.add(Wallet(user_id=user.id, address=address, label=label))
        db.session.commit()
        mongo.demo_seed_state.insert_one({"_id": "demo-four-wallets-v1"})
    if not mongo.demo_seed_state.find_one({"_id": "alert-rules-v1"}):
        for kind, threshold in (
            ("gas_below", "20"),
            ("price_below", "1000"),
            ("transfer", "0"),
            ("risky_approval", "60"),
        ):
            db.session.add(
                AlertRule(
                    user_id=user.id, chain_id=1, kind=kind, asset="native", threshold=threshold
                )
            )
        db.session.commit()
        mongo.demo_seed_state.insert_one({"_id": "alert-rules-v1"})
    if not mongo.demo_seed_state.find_one({"_id": "accounting-ledger-v1"}):
        existing_trade = db.session.scalar(
            db.select(Trade.id).filter_by(user_id=user.id).limit(1)
        )
        if existing_trade is None:
            # Synthetic historical examples demonstrate fee-aware FIFO without
            # pretending these manually entered trades came from the chain.
            db.session.add_all(
                [
                    Trade(
                        user_id=user.id,
                        chain_id=1,
                        token_address="native",
                        side="buy",
                        quantity="2",
                        total_usd="5000",
                        fee_usd="20",
                        occurred_at=datetime(2025, 1, 15, 12),
                    ),
                    Trade(
                        user_id=user.id,
                        chain_id=1,
                        token_address="native",
                        side="buy",
                        quantity="1",
                        total_usd="3000",
                        fee_usd="15",
                        occurred_at=datetime(2025, 3, 15, 12),
                    ),
                    Trade(
                        user_id=user.id,
                        chain_id=1,
                        token_address="native",
                        side="sell",
                        quantity="2.5",
                        total_usd="8500",
                        fee_usd="10",
                        occurred_at=datetime(2025, 6, 15, 12),
                    ),
                ]
            )
            db.session.commit()
        mongo.demo_seed_state.insert_one({"_id": "accounting-ledger-v1"})
    for index, address in enumerate(DEMO_ADDRESSES):
        mongo.balance_snapshots.update_one(
            {"address": address},
            {
                "$setOnInsert": {
                    "simulated": True,
                    "holdings": [
                        {
                            "chain_id": 1,
                            "chain": "Ethereum",
                            "symbol": "ETH",
                            "quantity": ("1.25", "0.25", "0.80", "0.40")[index],
                            "price_usd": "2400.00",
                        },
                        {
                            "chain_id": 137,
                            "chain": "Polygon",
                            "symbol": "POL",
                            "quantity": ("500", "100", "250", "80")[index],
                            "price_usd": "0.40",
                        },
                        {
                            "chain_id": 11155111,
                            "chain": "Sepolia",
                            "symbol": "ETH",
                            "quantity": "0.10",
                            "price_usd": "0",
                        },
                    ],
                }
            },
            upsert=True,
        )
