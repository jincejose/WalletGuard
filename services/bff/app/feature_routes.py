import csv
import io
from datetime import UTC, datetime
from decimal import Decimal

from flask import Response, current_app
from flask.views import MethodView
from flask_jwt_extended import get_jwt_identity, jwt_required
from flask_smorest import Blueprint, abort
from sqlalchemy.exc import IntegrityError

from .accounting import fifo
from .chains import ProviderError, rpc_batch, uint, verified_rpc
from .extensions import db
from .models import TaxExport, Trade, Wallet, WatchedToken, identifier
from .portfolio_features import check_approval, demo_approvals, discover, gas_snapshot, tokens_for
from .schemas import DiscoverySchema, ObjectSchema, SourceSchema, TaxYearSchema, TokenInputSchema
from .streaming import enqueue

features = Blueprint(
    "features",
    __name__,
    url_prefix="/api/v1",
    description="Token watchlists, discovery, gas and tax reports",
)


def ensure_demo(source):
    if source == "demo" and not current_app.config["DEMO_MODE"]:
        abort(422, message="Offline demo is disabled.")


def owned_wallet(wallet_id):
    wallet = db.session.scalar(
        db.select(Wallet).filter_by(id=str(wallet_id), user_id=get_jwt_identity())
    )
    if wallet is None:
        abort(404, message="Wallet not found.")
    return wallet


@features.route("/tokens")
class Tokens(MethodView):
    @jwt_required()
    @features.response(200, ObjectSchema)
    def get(self):
        return {"data": tokens_for(get_jwt_identity())}

    @jwt_required()
    @features.arguments(TokenInputSchema)
    @features.response(201, ObjectSchema)
    def post(self, data):
        if db.session.query(WatchedToken).filter_by(user_id=get_jwt_identity()).count() >= 10:
            abort(422, message="Up to ten custom tokens are supported per account.")
        chain, address = data["chain_id"], data["address"].lower()
        if any(
            token["chain_id"] == chain and token["address"] == address
            for token in tokens_for(get_jwt_identity())
        ):
            abort(409, message="Token is already included in your coverage.")
        try:
            url = verified_rpc(chain)
            decimals, symbol = rpc_batch(
                url,
                [
                    ("eth_call", [{"to": address, "data": "0x313ce567"}, "latest"]),
                    ("eth_call", [{"to": address, "data": "0x95d89b41"}, "latest"]),
                ],
            )
            decimals = uint(decimals)
            if decimals > 36:
                raise ValueError("Unsupported token decimals.")
            raw = bytes.fromhex(symbol[2:])
            if len(raw) >= 64:
                offset = int.from_bytes(raw[:32])
                length = int.from_bytes(raw[offset : offset + 32])
                raw = raw[offset + 32 : offset + 32 + min(length, 32)]
            symbol = raw.rstrip(b"\0").decode("utf-8")[:32]
            if not symbol or not symbol.isprintable():
                raise ValueError("Invalid token symbol.")
        except ProviderError as exc:
            abort(503, message=str(exc))
        except (ValueError, TypeError):
            abort(422, message="Token did not return supported ERC-20 metadata.")
        token = WatchedToken(
            user_id=get_jwt_identity(),
            chain_id=chain,
            address=address,
            symbol=symbol,
            decimals=decimals,
        )
        db.session.add(token)
        try:
            db.session.commit()
        except IntegrityError:
            db.session.rollback()
            abort(409, message="Token is already watched.")
        return {"data": {"address": address, "symbol": symbol, "decimals": decimals}}


@features.route("/tokens/<int:chain_id>/<string:address>")
class TokenDetail(MethodView):
    @jwt_required()
    @features.response(204)
    def delete(self, chain_id, address):
        token = db.session.scalar(
            db.select(WatchedToken).filter_by(
                user_id=get_jwt_identity(), chain_id=chain_id, address=address.lower()
            )
        )
        if token is None:
            abort(404, message="Custom watched token not found. Catalog tokens are built in.")
        db.session.delete(token)
        db.session.commit()


@features.route("/approvals/discover")
class Discover(MethodView):
    @jwt_required()
    @features.arguments(DiscoverySchema)
    @features.response(200, ObjectSchema)
    def post(self, data):
        wallet = owned_wallet(data["wallet_id"])
        ensure_demo(data["source"])
        if data["source"] == "demo":
            return {
                "data": {
                    "approvals": demo_approvals(wallet),
                    "simulated": True,
                    "coverage": "Offline seeded approvals; no RPC requests or real revocation.",
                }
            }
        try:
            pairs, coverage = discover(wallet, data["chain_id"], data["from_block"])
            approvals, errors = [], []
            for token, spender in pairs:
                try:
                    entry = check_approval(wallet, data["chain_id"], token, spender)
                    if int(entry["allowance_raw"]):
                        approvals.append(entry)
                except (ProviderError, ValueError):
                    errors.append({"token": token, "spender": spender, "status": "unavailable"})
            return {
                "data": {"approvals": approvals, "errors": errors, "simulated": False, **coverage}
            }
        except ProviderError as exc:
            abort(503, message=str(exc))
        except ValueError as exc:
            abort(422, message=str(exc))


@features.route("/gas")
class Gas(MethodView):
    @jwt_required()
    @features.arguments(SourceSchema, location="query")
    @features.response(200, ObjectSchema)
    def get(self, data):
        source = data.get("source", "live")
        ensure_demo(source)
        return {"data": gas_snapshot(source)}


@features.route("/tax-exports")
class Exports(MethodView):
    @jwt_required()
    @features.response(200, ObjectSchema)
    def get(self):
        exports = db.session.scalars(
            db.select(TaxExport)
            .filter_by(user_id=get_jwt_identity())
            .order_by(TaxExport.created_at.desc())
            .limit(50)
        )
        return {
            "data": [
                {
                    "id": item.id,
                    "year": item.year,
                    "created_at": item.created_at.isoformat(),
                    "method": "FIFO",
                }
                for item in exports
            ]
        }

    @jwt_required()
    @features.arguments(TaxYearSchema)
    @features.response(201, ObjectSchema)
    def post(self, data):
        report = fifo(
            db.session.scalars(db.select(Trade).filter_by(user_id=get_jwt_identity())).all()
        )
        year = data["year"]
        sales = [
            row
            for row in report["trades"]
            if row["side"] == "sell" and row["occurred_at"].startswith(f"{year}-")
        ]
        export_id = identifier()
        payload = {
            "schema_version": 1,
            "export_id": export_id,
            "idempotency_key": export_id,
            "year": year,
            "cost_basis_method": "FIFO",
            "currency": "USD",
            "capital_gain_usd": str(
                sum((Decimal(row["realized_gain_usd"]) for row in sales), Decimal(0))
            ),
            "disposals": sales,
            "coverage": report["coverage"],
            "generated_at": datetime.now(UTC).isoformat(),
        }
        db.session.add(
            TaxExport(id=export_id, user_id=get_jwt_identity(), year=year, payload=payload)
        )
        enqueue("tax", {"export_id": export_id, "erp_payload": payload}, get_jwt_identity())
        db.session.commit()
        return {"data": payload}


@features.route("/tax-exports/<string:export_id>/<string:format>")
class ExportDownload(MethodView):
    @jwt_required()
    @features.doc(
        responses={200: {"description": "Persisted ERP JSON payload or year-filtered CSV"}}
    )
    def get(self, export_id, format):
        export = db.session.scalar(
            db.select(TaxExport).filter_by(id=export_id, user_id=get_jwt_identity())
        )
        if export is None:
            abort(404, message="Export not found.")
        if format == "erp":
            return export.payload
        if format != "csv":
            abort(404, message="Unknown format.")
        output = io.StringIO(newline="")
        fields = [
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
        ]
        writer = csv.DictWriter(output, fieldnames=fields)
        writer.writeheader()
        writer.writerows(export.payload["disposals"])
        return Response(
            output.getvalue(),
            mimetype="text/csv",
            headers={
                "Content-Disposition": f'attachment; filename="walletguard-{export.year}-fifo.csv"',
                "X-Cost-Basis-Method": "FIFO",
            },
        )
