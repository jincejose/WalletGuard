"""Idempotently bootstrap topics, CDC privileges and the MySQL connector."""

import json
import os
import time
from urllib.request import Request, urlopen

import pymysql
from kafka.admin import KafkaAdminClient, NewTopic
from kafka.errors import TopicAlreadyExistsError

connection = pymysql.connect(
    host="mysql", user="root", password=os.environ["MYSQL_ROOT_PASSWORD"]
)
with connection.cursor() as cursor:
    cursor.execute(
        "CREATE USER IF NOT EXISTS 'debezium'@'%%' IDENTIFIED BY %s",
        (os.environ["CDC_PASSWORD"],),
    )
    cursor.execute(
        "ALTER USER 'debezium'@'%%' IDENTIFIED BY %s", (os.environ["CDC_PASSWORD"],)
    )
    cursor.execute(
        "GRANT SELECT, RELOAD, SHOW DATABASES, REPLICATION SLAVE, REPLICATION CLIENT, LOCK TABLES ON *.* TO 'debezium'@'%'"
    )
connection.close()
admin = KafkaAdminClient(bootstrap_servers="redpanda:9092")
for topic in (
    "walletguard.chain.transfers.v1",
    "walletguard.chain.approvals.v1",
    "walletguard.chain.network.v1",
    "walletguard.market.gas.v1",
    "walletguard.market.prices.v1",
    "walletguard.alerts.triggered.v1",
    "walletguard.tax.exports.v1",
    "walletguard.retry.v1",
    "walletguard.dead-letter.v1",
):
    try:
        admin.create_topics([NewTopic(topic, 1, 1)])
    except TopicAlreadyExistsError:
        pass
admin.close()
database = os.environ.get("MYSQL_DATABASE", "walletguard")
config = {
    "connector.class": "io.debezium.connector.mysql.MySqlConnector",
    "database.hostname": "mysql",
    "database.port": "3306",
    "database.user": "debezium",
    "database.password": os.environ["CDC_PASSWORD"],
    "database.server.id": "184054",
    "topic.prefix": "walletguard.cdc",
    "database.include.list": database,
    "table.include.list": ",".join(
        f"{database}.{table}"
        for table in (
            "wallets",
            "watched_tokens",
            "alert_rules",
            "tax_exports",
            "outbox_events",
        )
    ),
    "schema.history.internal.kafka.bootstrap.servers": "redpanda:9092",
    "schema.history.internal.kafka.topic": "walletguard.schema-history",
    "include.schema.changes": "false",
    "snapshot.mode": "initial",
    "database.allowPublicKeyRetrieval": "true",
    "database.ssl.mode": "disabled",
    "tombstones.on.delete": "false",
    "decimal.handling.mode": "string",
}
for attempt in range(60):
    try:
        req = Request(
            "http://debezium:8083/connectors/walletguard-mysql/config",
            data=json.dumps(config).encode(),
            headers={"Content-Type": "application/json"},
            method="PUT",
        )
        with urlopen(req, timeout=15) as response:
            assert response.status in (200, 201)
        print("CDC connector configured; inspect /connectors/walletguard-mysql/status")
        break
    except OSError:
        if attempt == 59:
            raise
        time.sleep(3)
