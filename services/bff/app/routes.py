from datetime import UTC, datetime
from decimal import Decimal, localcontext

from flask import current_app
from flask.views import MethodView
from flask_jwt_extended import (
    create_access_token,
    create_refresh_token,
    get_jwt_identity,
    jwt_required,
)
from flask_smorest import Blueprint, abort
from sqlalchemy.exc import IntegrityError
from werkzeug.security import check_password_hash, generate_password_hash

from .accounting import enrich_holdings
from .cache import cached
from .chains import live_snapshot
from .extensions import db
from .models import Trade, User, Wallet
from .portfolio_features import tokens_for
from .seed import DEMO_ADDRESSES
from .schemas import (
    LoginSchema,
    PortfolioSchema,
    RegistrationSchema,
    RuntimeSchema,
    SessionSchema,
    SourceSchema,
    UserSchema,
    WalletInputSchema,
    WalletSchema,
)

auth = Blueprint("auth", __name__, url_prefix="/api/v1/auth", description="JWT authentication")
wallets = Blueprint(
    "wallets", __name__, url_prefix="/api/v1/wallets", description="Watch-only wallets"
)
portfolio = Blueprint(
    "portfolio", __name__, url_prefix="/api/v1", description="Portfolio snapshots"
)


def session(user):
    return {
        "access_token": create_access_token(identity=user.id),
        "refresh_token": create_refresh_token(identity=user.id),
        "user": user,
    }


@auth.route("/register")
class Register(MethodView):
    @auth.doc(security=[])
    @auth.arguments(RegistrationSchema)
    @auth.response(201, SessionSchema)
    def post(self, data):
        user = User(
            email=data["email"].lower(), password_hash=generate_password_hash(data["password"])
        )
        db.session.add(user)
        try:
            db.session.commit()
        except IntegrityError:
            db.session.rollback()
            abort(409, message="An account with this email already exists.")
        return session(user)


@auth.route("/login")
class Login(MethodView):
    @auth.doc(security=[])
    @auth.arguments(LoginSchema)
    @auth.response(200, SessionSchema)
    def post(self, data):
        user = db.session.scalar(db.select(User).filter_by(email=data["email"].lower()))
        # Compare against a real hash even for unknown emails to reduce account timing differences.
        password_hash = user.password_hash if user else current_app.config["DUMMY_PASSWORD_HASH"]
        valid = check_password_hash(password_hash, data["password"])
        if not user or not valid:
            abort(401, message="Invalid email or password.")
        return session(user)


@auth.route("/refresh")
class Refresh(MethodView):
    @jwt_required(refresh=True)
    @auth.response(200, SessionSchema)
    def post(self):
        user = db.session.get(User, get_jwt_identity())
        if not user:
            abort(401, message="Account no longer exists.")
        return session(user)


@auth.route("/me")
class Me(MethodView):
    @jwt_required()
    @auth.response(200, UserSchema)
    def get(self):
        user = db.session.get(User, get_jwt_identity())
        if not user:
            abort(401, message="Account no longer exists.")
        return user


@wallets.route("")
class WalletList(MethodView):
    @jwt_required()
    @wallets.response(200, WalletSchema(many=True))
    def get(self):
        return db.session.scalars(
            db.select(Wallet)
            .filter_by(user_id=get_jwt_identity())
            .order_by(Wallet.label, Wallet.id)
        ).all()

    @jwt_required()
    @wallets.arguments(WalletInputSchema)
    @wallets.response(201, WalletSchema)
    def post(self, data):
        label = data["label"].strip()
        if not label:
            abort(422, message="Wallet label must not be blank.")
        if (
            len(
                db.session.scalars(db.select(Wallet.id).filter_by(user_id=get_jwt_identity())).all()
            )
            >= 20
        ):
            abort(422, message="A watchlist supports up to 20 wallets.")
        wallet = Wallet(user_id=get_jwt_identity(), address=data["address"].lower(), label=label)
        db.session.add(wallet)
        try:
            db.session.commit()
        except IntegrityError:
            db.session.rollback()
            abort(409, message="This wallet is already on your watchlist.")
        return wallet


@wallets.route("/<string:wallet_id>")
class WalletDetail(MethodView):
    @jwt_required()
    @wallets.response(204)
    def delete(self, wallet_id):
        wallet = db.session.scalar(
            db.select(Wallet).filter_by(id=wallet_id, user_id=get_jwt_identity())
        )
        if not wallet:
            abort(404, message="Wallet not found.")
        db.session.delete(wallet)
        db.session.commit()


def load_balances(address):
    doc = current_app.extensions["mongo_db"].balance_snapshots.find_one({"address": address})
    return doc.get("holdings", []) if doc else []


@portfolio.route("/runtime")
class Runtime(MethodView):
    @portfolio.doc(security=[])
    @portfolio.response(200, RuntimeSchema)
    def get(self):
        return {
            "demo_mode": current_app.config["DEMO_MODE"],
            "phase": "P6",
            "walletconnect_project_id": current_app.config["WALLETCONNECT_PROJECT_ID"],
        }


@portfolio.route("/portfolio")
class Portfolio(MethodView):
    @jwt_required()
    @portfolio.arguments(SourceSchema, location="query")
    @portfolio.response(200, PortfolioSchema)
    def get(self, query):
        owned = db.session.scalars(
            db.select(Wallet)
            .filter_by(user_id=get_jwt_identity())
            .order_by(Wallet.label, Wallet.id)
        ).all()
        aggregated = {}
        wallet_breakdown = []
        demo = query.get("source", "live") == "demo"
        if demo and not current_app.config["DEMO_MODE"]:
            abort(422, message="Demo data is disabled on this server.")
        if demo:
            # Keep the sample portfolio focused on its four seeded wallets.
            # User-added/live watchlist entries belong in the live view and
            # have no synthetic fixture balances.
            demo_addresses = {address.lower() for address in DEMO_ADDRESSES}
            owned = [wallet for wallet in owned if wallet.address.lower() in demo_addresses]
        if not demo:
            snapshot = live_snapshot(
                [wallet.address for wallet in owned], tokens_for(get_jwt_identity())
            )
            enrich_holdings(
                snapshot["holdings"],
                db.session.scalars(db.select(Trade).filter_by(user_id=get_jwt_identity())).all(),
            )
            partial = any(item["status"] != "ok" for item in snapshot["networks"]) or any(
                item["price_usd"] is None for item in snapshot["holdings"]
            )
            for wallet in owned:
                wallet_entries = snapshot["wallet_holdings"].get(wallet.address, [])
                known_values = [
                    Decimal(item["value_usd"])
                    for item in wallet_entries
                    if item["value_usd"] is not None
                ]
                wallet_partial = any(
                    item["status"] != "ok" for item in snapshot["networks"]
                ) or any(item["value_usd"] is None for item in wallet_entries)
                wallet_breakdown.append(
                    {
                        "id": wallet.id,
                        "address": wallet.address,
                        "label": wallet.label,
                        "holdings": wallet_entries,
                        "total_value_usd": (
                            str(sum(known_values, Decimal(0))) if known_values else None
                        ),
                        "total_is_partial": wallet_partial,
                    }
                )
            with localcontext() as ctx:
                ctx.prec = 100
                total = sum(
                    (
                        Decimal(entry["value_usd"])
                        for entry in snapshot["holdings"]
                        if entry["value_usd"] is not None
                    ),
                    Decimal(0),
                )
            return {
                **snapshot,
                "wallets": owned,
                "wallet_breakdown": wallet_breakdown,
                "total_value_usd": str(total),
                "simulated": False,
                "total_is_partial": partial,
                "coverage": (
                    "Native ETH/POL plus catalog and custom watched ERC-20 balances. "
                    "NFT/DeFi and unknown tokens are outside this coverage. Missing data is "
                    "unavailable, not zero. Sepolia has "
                    "no monetary value. Quotes may be cached for 60 seconds; balances for "
                    "20 seconds."
                ),
            }
        if demo:
            for wallet in owned:
                entries = cached(
                    "balances",
                    f"balances:demo:v1:{wallet.address}",
                    lambda address=wallet.address: load_balances(address),
                )
                wallet_entries = []
                for entry in entries:
                    value = (
                        str(Decimal(entry["quantity"]) * Decimal(entry["price_usd"]))
                        if entry.get("price_usd") is not None
                        else None
                    )
                    wallet_entries.append({**entry, "value_usd": value})
                    key = (entry["chain_id"], entry["symbol"])
                    if key not in aggregated:
                        aggregated[key] = {**entry, "quantity": Decimal("0")}
                    aggregated[key]["quantity"] += Decimal(entry["quantity"])
                wallet_total = sum(
                    (
                        Decimal(item["value_usd"])
                        for item in wallet_entries
                        if item["value_usd"] is not None
                    ),
                    Decimal(0),
                )
                wallet_breakdown.append(
                    {
                        "id": wallet.id,
                        "address": wallet.address,
                        "label": wallet.label,
                        "holdings": wallet_entries,
                        "total_value_usd": str(wallet_total),
                        "total_is_partial": any(
                            item["value_usd"] is None for item in wallet_entries
                        ),
                    }
                )
        holdings = []
        total = Decimal("0")
        for entry in sorted(
            aggregated.values(), key=lambda item: (item["chain_id"], item["symbol"])
        ):
            value = entry["quantity"] * Decimal(entry["price_usd"])
            total += value
            avg = Decimal(entry["price_usd"]) * Decimal("0.8")
            holdings.append(
                {
                    **entry,
                    "quantity": str(entry["quantity"]),
                    "value_usd": str(value),
                    "average_buy_price_usd": str(avg),
                    "net_profit_loss_usd": str(value - avg * entry["quantity"]),
                    "accounting_coverage": "Simulated weighted-average acquisition basis.",
                }
            )
        return {
            "wallets": owned,
            "wallet_breakdown": wallet_breakdown,
            "holdings": holdings,
            "total_value_usd": str(total),
            "simulated": demo,
            "as_of": datetime.now(UTC).isoformat(),
            "coverage": (
                "P1 simulated fixture snapshot; only seeded addresses have balances. "
                "Sepolia test assets are valued at $0."
                if demo
                else "Live indexing is not implemented in P1; balances are unavailable."
            ),
        }
