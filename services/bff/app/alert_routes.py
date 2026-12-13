import json
import os
import time

from flask import Response, current_app, request, stream_with_context
from flask.views import MethodView
from flask_jwt_extended import get_jwt, get_jwt_identity, jwt_required
from flask_smorest import Blueprint, abort
from marshmallow import Schema, fields, validate

from .extensions import db
from .models import AlertRule, Notification
from .schemas import ObjectSchema
from .streaming import enqueue, notification_dict

alerts = Blueprint(
    "alerts",
    __name__,
    url_prefix="/api/v1",
    description="Alert rules, durable notifications and authenticated SSE",
)


class RuleSchema(Schema):
    kind = fields.String(
        required=True,
        validate=validate.OneOf(
            [
                "gas_below",
                "high_gas_fee",
                "price_above",
                "price_below",
                "transfer",
                "risky_approval",
                "unlimited_allowance",
                "unverified_contract",
                "suspicious_transaction",
                "network_change",
                "dangerous_permission",
            ]
        ),
    )
    chain_id = fields.Integer(required=True, validate=validate.OneOf([1, 137, 11155111]))
    asset = fields.String(
        load_default="native", validate=validate.Regexp(r"^(native|0x[a-fA-F0-9]{40})$")
    )
    threshold = fields.String(
        load_default="0", validate=validate.Regexp(r"^(0|[1-9][0-9]{0,14})(\.[0-9]{1,12})?$")
    )
    enabled = fields.Boolean(load_default=True)


def rule_dict(row):
    return {
        key: getattr(row, key)
        for key in ("id", "kind", "chain_id", "asset", "threshold", "enabled")
    }


@alerts.route("/alert-rules")
class Rules(MethodView):
    @jwt_required()
    @alerts.response(200, ObjectSchema)
    def get(self):
        return {
            "data": [
                rule_dict(row)
                for row in db.session.scalars(
                    db.select(AlertRule).filter_by(user_id=get_jwt_identity())
                )
            ]
        }

    @jwt_required()
    @alerts.arguments(RuleSchema)
    @alerts.response(201, ObjectSchema)
    def post(self, data):
        data["asset"] = data["asset"].lower()
        if db.session.query(AlertRule).filter_by(user_id=get_jwt_identity()).count() >= 50:
            abort(422, message="Maximum 50 rules per account.")
        row = AlertRule(user_id=get_jwt_identity(), **data)
        db.session.add(row)
        db.session.commit()
        return {"data": rule_dict(row)}


@alerts.route("/alert-rules/<string:rule_id>")
class RuleDetail(MethodView):
    @jwt_required()
    @alerts.arguments(RuleSchema)
    @alerts.response(200, ObjectSchema)
    def put(self, data, rule_id):
        data["asset"] = data["asset"].lower()
        row = db.session.scalar(
            db.select(AlertRule).filter_by(id=rule_id, user_id=get_jwt_identity())
        )
        if row is None:
            abort(404, message="Rule not found.")
        for key, value in data.items():
            setattr(row, key, value)
        row.last_matched = False
        db.session.commit()
        return {"data": rule_dict(row)}

    @jwt_required()
    @alerts.response(204)
    def delete(self, rule_id):
        row = db.session.scalar(
            db.select(AlertRule).filter_by(id=rule_id, user_id=get_jwt_identity())
        )
        if row is None:
            abort(404, message="Rule not found.")
        db.session.delete(row)
        db.session.commit()


@alerts.route("/notifications")
class Notifications(MethodView):
    @jwt_required()
    @alerts.response(200, ObjectSchema)
    def get(self):
        return {
            "data": [
                notification_dict(row)
                for row in db.session.scalars(
                    db.select(Notification)
                    .filter_by(user_id=get_jwt_identity())
                    .order_by(Notification.id.desc())
                    .limit(100)
                )
            ]
        }


class ReadSchema(Schema):
    read = fields.Boolean(required=True)


class MonitoringSchema(Schema):
    enabled = fields.Boolean(required=True)


class NetworkChangeSchema(Schema):
    address = fields.String(required=True, validate=validate.Regexp(r"^0x[a-fA-F0-9]{40}$"))
    from_chain_id = fields.Integer(required=True, validate=validate.Range(min=1, max=4294967295))
    to_chain_id = fields.Integer(required=True, validate=validate.Range(min=1, max=4294967295))


@alerts.route("/wallet-events/network-change")
class NetworkChange(MethodView):
    @jwt_required()
    @alerts.arguments(NetworkChangeSchema)
    @alerts.response(202, ObjectSchema)
    def post(self, data):
        if data["from_chain_id"] == data["to_chain_id"]:
            abort(422, message="The wallet is already on that network.")
        event = enqueue(
            "network_change",
            {
                "chain_id": data["to_chain_id"],
                "address": data["address"].lower(),
                "from_chain_id": data["from_chain_id"],
                "to_chain_id": data["to_chain_id"],
            },
            get_jwt_identity(),
        )
        db.session.commit()
        return {"data": {"event_id": event["id"], "status": "queued"}}


@alerts.route("/demo/monitoring-alert")
class MonitoringDemo(MethodView):
    @jwt_required()
    @alerts.arguments(MonitoringSchema)
    @alerts.response(200, ObjectSchema)
    def post(self, data):
        if not current_app.config["DEMO_MODE"]:
            abort(404, message="Demo monitoring controls disabled.")
        from .observability import DEMO_ALERT

        DEMO_ALERT.set(1 if data["enabled"] else 0)
        current_app.logger.warning(
            "monitoring_demo_alert", extra={"data": {"enabled": data["enabled"]}}
        )
        return {"data": {"enabled": data["enabled"]}}


@alerts.route("/notifications/<int:notification_id>")
class NotificationDetail(MethodView):
    @jwt_required()
    @alerts.arguments(ReadSchema)
    @alerts.response(200, ObjectSchema)
    def patch(self, data, notification_id):
        row = db.session.scalar(
            db.select(Notification).filter_by(id=notification_id, user_id=get_jwt_identity())
        )
        if row is None:
            abort(404, message="Notification not found.")
        row.read = data["read"]
        db.session.commit()
        return {"data": notification_dict(row)}


@alerts.route("/notifications/stream")
class Stream(MethodView):
    @jwt_required()
    @alerts.doc(
        responses={
            200: {"description": "SSE notifications; bearer header, Last-Event-ID resume cursor"}
        }
    )
    def get(self):
        owner = get_jwt_identity()
        expiry = min(get_jwt()["exp"], time.time() + 55)
        try:
            cursor = max(0, int(request.headers.get("Last-Event-ID", "0")))
        except ValueError:
            abort(422, message="Invalid SSE resume cursor.")

        @stream_with_context
        def generate():
            nonlocal cursor
            yield ": connected\n\n"
            while time.time() < expiry:
                db.session.remove()
                rows = db.session.scalars(
                    db.select(Notification)
                    .where(Notification.user_id == owner, Notification.id > cursor)
                    .order_by(Notification.id)
                    .limit(100)
                ).all()
                for row in rows:
                    cursor = row.id
                    payload = json.dumps(notification_dict(row))
                    yield f"id: {row.id}\nevent: notification\ndata: {payload}\n\n"
                yield ": heartbeat\n\n"
                time.sleep(1)

        return Response(
            generate(),
            mimetype="text/event-stream",
            headers={"X-Accel-Buffering": "no", "Cache-Control": "no-store"},
        )


@alerts.route("/demo/simulations/<string:kind>")
class Simulate(MethodView):
    @jwt_required()
    @alerts.response(202, ObjectSchema)
    def post(self, kind):
        if not current_app.config["DEMO_MODE"]:
            abort(404, message="Demo simulations are disabled.")
        values = {
            "gas-drop": ("gas", {"gas_gwei": "8"}),
            "high-gas-fee": ("gas", {"gas_gwei": "120"}),
            "transfer": ("transfer", {"quantity": "1", "asset": "native"}),
            "risky-approval": ("approval", {"risk_score": 95}),
            "unlimited-allowance": (
                "approval",
                {
                    "allowance_raw": str(2**256 - 1),
                    "current_allowance_raw": str(2**256 - 1),
                    "risk_score": 60,
                    "verification_status": "verified",
                },
            ),
            "unverified-contract": (
                "approval",
                {
                    "allowance_raw": "1",
                    "current_allowance_raw": "1",
                    "risk_score": 35,
                    "verification_status": "unverified",
                },
            ),
            "suspicious-transaction": (
                "transfer",
                {"quantity": "1", "asset": "native", "suspicious": True},
            ),
            "network-change": (
                "network_change",
                {"from_chain_id": 1, "to_chain_id": 137},
            ),
            "dangerous-permission": (
                "approval",
                {
                    "allowance_raw": "1",
                    "current_allowance_raw": "1",
                    "risk_score": 95,
                    "verification_status": "verified",
                    "blocklisted": True,
                },
            ),
            "price-target": ("price", {"asset": "native", "price_usd": "900"}),
            "failure": ("failure", {}),
        }
        if kind not in values:
            abort(404, message="Unknown simulation.")
        event_kind, payload = values[kind]
        event = enqueue(event_kind, {"chain_id": 1, **payload}, get_jwt_identity(), simulated=True)
        db.session.commit()
        return {
            "data": {
                "event_id": event["id"],
                "status": "queued in MySQL outbox; waiting for CDC and consumer",
            }
        }


@alerts.route("/indexing/status")
class IndexingStatus(MethodView):
    @jwt_required()
    @alerts.response(200, ObjectSchema)
    def get(self):
        rows = list(
            current_app.extensions["mongo_db"].indexer_checkpoints.find(
                {}, {"_id": 1, "next_block": 1, "head_block": 1, "updated_at": 1, "coverage": 1}
            )
        )
        return {"data": rows}


@alerts.route("/dead-letters")
class DeadLetters(MethodView):
    @jwt_required()
    @alerts.response(200, ObjectSchema)
    def get(self):
        from kafka import KafkaConsumer, TopicPartition

        broker = os.environ.get("KAFKA_BOOTSTRAP_SERVERS")
        if not broker:
            abort(503, message="Kafka is not configured.")
        consumer = None
        try:
            consumer = KafkaConsumer(
                bootstrap_servers=broker,
                group_id=None,
                enable_auto_commit=False,
                consumer_timeout_ms=1500,
                request_timeout_ms=5000,
                api_version_auto_timeout_ms=3000,
                value_deserializer=lambda value: json.loads(value),
            )
            partition = TopicPartition("walletguard.dead-letter.v1", 0)
            consumer.assign([partition])
            end = consumer.end_offsets([partition])[partition]
            consumer.seek(
                partition, max(consumer.beginning_offsets([partition])[partition], end - 200)
            )
            rows = []
            for message in consumer:
                event = message.value
                if event.get("event", {}).get("user_id") == get_jwt_identity():
                    rows.append(
                        {
                            key: event.get(key)
                            for key in ("id", "attempts", "error_type", "original_topic")
                        }
                    )
                if message.offset >= end - 1:
                    break
            return {"data": rows}
        except Exception:
            abort(503, message="Dead-letter broker is unavailable.")
        finally:
            if consumer:
                consumer.close()
