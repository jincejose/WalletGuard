"""At-least-once Kafka consumer with durable idempotency, retry and DLQ."""

import json
import os
import time

from kafka import KafkaConsumer, KafkaProducer, TopicPartition
from prometheus_client import Counter, Gauge, start_http_server

from app import create_app
from app.extensions import db
from app.streaming import evaluate

ERRORS = Counter("walletguard_consumer_failures_total", "Failed event attempts")
DLQ = Counter("walletguard_dead_letter_total", "Dead-lettered events")
LAG = Gauge(
    "walletguard_consumer_lag", "Consumer partition lag", ["topic", "partition"]
)
LAST = Gauge(
    "walletguard_consumer_last_event_timestamp", "Last processed event timestamp"
)


def main():
    app = create_app()
    start_http_server(9101)
    while True:
        try:
            producer = KafkaProducer(
                bootstrap_servers=os.environ["KAFKA_BOOTSTRAP_SERVERS"],
                value_serializer=lambda value: json.dumps(value).encode(),
                acks="all",
                retries=5,
            )
            consumer = KafkaConsumer(
                bootstrap_servers=os.environ["KAFKA_BOOTSTRAP_SERVERS"],
                group_id="walletguard-alerts-v1",
                auto_offset_reset="earliest",
                enable_auto_commit=False,
                value_deserializer=lambda value: json.loads(value) if value else None,
                metadata_max_age_ms=5000,
                max_poll_interval_ms=300000,
            )
            consumer.subscribe(
                pattern=r"walletguard\.(cdc\..*|chain\..*|market\..*|retry\.v1)"
            )
            break
        except Exception:
            app.logger.warning("kafka_startup_retry")
            time.sleep(5)
    for message in consumer:
        event = message.value
        if not event or message.topic in (
            "walletguard.dead-letter.v1",
            "walletguard.alerts.triggered.v1",
            "walletguard.tax.exports.v1",
        ):
            consumer.commit()
            continue
        with app.app_context():
            try:
                if message.topic.startswith("walletguard.cdc."):
                    body = event.get("payload", event)
                    if body.get("source", {}).get(
                        "table"
                    ) == "outbox_events" and body.get("after"):
                        after = body["after"]
                        value = after["payload"]
                        if isinstance(value, str):
                            value = json.loads(value)
                        producer.send(after["topic"], value=value).get(timeout=15)
                        app.logger.info(
                            "cdc_outbox_relay",
                            extra={
                                "data": {
                                    "event_id": after["id"],
                                    "topic": after["topic"],
                                }
                            },
                        )
                    else:
                        app.extensions["mongo_db"].cdc_events.update_one(
                            {
                                "_id": f"{message.topic}:{message.partition}:{message.offset}"
                            },
                            {"$set": {"topic": message.topic, "event": body}},
                            upsert=True,
                        )
                    consumer.commit()
                    continue
                for attempt in range(3):
                    try:
                        notifications = evaluate(event)
                        for notification in notifications:
                            producer.send(
                                "walletguard.alerts.triggered.v1", value=notification
                            ).get(timeout=15)
                        break
                    except Exception as exc:
                        db.session.rollback()
                        ERRORS.inc()
                        app.logger.warning(
                            "event_retry",
                            extra={
                                "data": {
                                    "event_id": event.get("id"),
                                    "attempt": attempt + 1,
                                    "error_type": type(exc).__name__,
                                }
                            },
                        )
                        if attempt == 2:
                            producer.send(
                                "walletguard.dead-letter.v1",
                                value={
                                    "id": event.get("id"),
                                    "event": event,
                                    "original_topic": message.topic,
                                    "attempts": 3,
                                    "error_type": type(exc).__name__,
                                },
                            ).get(timeout=15)
                            DLQ.inc()
                        else:
                            time.sleep(2**attempt)
                consumer.commit()
                LAST.set(time.time())
                for partition in consumer.assignment():
                    end = consumer.end_offsets([partition])[partition]
                    LAG.labels(partition.topic, str(partition.partition)).set(
                        max(0, end - consumer.position(partition))
                    )
            except Exception:
                db.session.rollback()
                app.logger.exception("consumer_delivery_failed")
                # Re-read the uncommitted record after infrastructure recovers.
                consumer.seek(
                    TopicPartition(message.topic, message.partition),
                    message.offset,
                )
                time.sleep(3)


if __name__ == "__main__":
    main()
