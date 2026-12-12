import csv
import io
from datetime import UTC, datetime
from decimal import Decimal

from flask import Response
from flask.views import MethodView
from flask_jwt_extended import get_jwt_identity, jwt_required
from flask_smorest import Blueprint, abort

from .accounting import LedgerError, fifo
from .chains import ProviderError, chain_catalog
from .extensions import db
from .models import Trade, User, Wallet, identifier
from .portfolio_features import check_approval, tokens_for
from .schemas import (
    AccountingSchema,
    ApprovalInputSchema,
    ApprovalSchema,
    ChainsSchema,
    TradeInputSchema,
)

p2 = Blueprint(
    "p2",
    __name__,
    url_prefix="/api/v1",
    description="Live chains, approval checks and FIFO acquisition accounting",
)


def owned_trades():
    return db.session.scalars(db.select(Trade).filter_by(user_id=get_jwt_identity())).all()


def lock_ledger():
    # Serialize writes per account on MySQL so concurrent sells cannot overspend a lot.
    db.session.execute(db.select(User).filter_by(id=get_jwt_identity()).with_for_update())


@p2.route("/chains")
class Chains(MethodView):
    @jwt_required()
    @p2.response(200, ChainsSchema)
    def get(self):
        return {"chains": chain_catalog()}


@p2.route("/approvals/check")
class ApprovalCheck(MethodView):
    @jwt_required()
    @p2.arguments(ApprovalInputSchema)
    @p2.response(200, ApprovalSchema)
    def post(self, data):
        wallet = db.session.scalar(
            db.select(Wallet).filter_by(id=str(data["wallet_id"]), user_id=get_jwt_identity())
        )
        if not wallet:
            abort(404, message="Wallet not found.")
        try:
            return check_approval(
                wallet, data["chain_id"], data["token"].lower(), data["spender"].lower()
            )
        except ProviderError as exc:
            abort(503, message=str(exc))
        except ValueError as exc:
            abort(422, message=str(exc))


@p2.route("/accounting")
class Accounting(MethodView):
    @jwt_required()
    @p2.response(200, AccountingSchema)
    def get(self):
        return fifo(owned_trades())

    @jwt_required()
    @p2.arguments(TradeInputSchema)
    @p2.response(201, AccountingSchema)
    def post(self, data):
        data["token_address"] = data["token_address"].lower()
        if data["token_address"] != "native" and not any(
            token["chain_id"] == data["chain_id"] and token["address"] == data["token_address"]
            for token in tokens_for(get_jwt_identity())
        ):
            abort(422, message="Add the token to your watchlist before recording its trades.")
        if Decimal(data["quantity"]) <= 0:
            abort(422, message="Quantity must be greater than zero.")
        if data["side"] == "sell" and Decimal(data["fee_usd"]) > Decimal(data["total_usd"]):
            abort(422, message="Sale fees cannot exceed gross proceeds.")
        occurred_at = data["occurred_at"].astimezone(UTC)
        if occurred_at > datetime.now(UTC):
            abort(422, message="Trade timestamp cannot be in the future.")
        data["occurred_at"] = occurred_at.replace(tzinfo=None)
        lock_ledger()
        trades = owned_trades()
        if len(trades) >= 5000:
            abort(422, message="This ledger supports up to 5000 manual trades.")
        trade = Trade(id=identifier(), user_id=get_jwt_identity(), **data)
        if any(
            entry.occurred_at == trade.occurred_at
            and entry.chain_id == trade.chain_id
            and entry.token_address == trade.token_address
            for entry in trades
        ):
            abort(422, message="Use distinct timestamps for trades on the same network.")
        try:
            report = fifo([*trades, trade])
        except LedgerError as exc:
            abort(422, message=str(exc))
        db.session.add(trade)
        db.session.commit()
        return report


@p2.route("/accounting/<string:trade_id>")
class TradeDetail(MethodView):
    @jwt_required()
    @p2.response(204)
    def delete(self, trade_id):
        lock_ledger()
        trades = owned_trades()
        trade = next((entry for entry in trades if entry.id == trade_id), None)
        if trade is None:
            abort(404, message="Trade not found.")
        try:
            fifo([entry for entry in trades if entry.id != trade_id])
        except LedgerError:
            abort(409, message="Remove dependent sales before deleting this acquisition.")
        db.session.delete(trade)
        db.session.commit()


@p2.route("/accounting/export.csv")
class AccountingExport(MethodView):
    @jwt_required()
    @p2.doc(
        responses={
            200: {
                "description": "FIFO ledger CSV",
                "content": {"text/csv": {"schema": {"type": "string"}}},
            }
        }
    )
    def get(self):
        report = fifo(owned_trades())
        output = io.StringIO(newline="")
        writer = csv.DictWriter(
            output,
            fieldnames=[
                "id",
                "chain_id",
                "token_address",
                "side",
                "quantity",
                "total_usd",
                "fee_usd",
                "occurred_at",
                "cost_basis_usd",
                "realized_gain_usd",
            ],
        )
        writer.writeheader()
        writer.writerows(report["trades"])
        return Response(
            output.getvalue(),
            mimetype="text/csv",
            headers={"Content-Disposition": 'attachment; filename="walletguard-fifo-usd.csv"'},
        )
