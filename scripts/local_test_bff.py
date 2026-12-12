"""Browser-test server ONLY: uses SQLite, mongomock and fakeredis, not real databases."""

import sys
from pathlib import Path

import fakeredis
import mongomock
from flask_migrate import upgrade
from waitress import serve

SERVICE = Path(__file__).resolve().parents[1] / "services" / "bff"
sys.path.insert(0, str(SERVICE))

from app import create_app  # noqa: E402
from app.seed import seed_demo  # noqa: E402


def main():
    app = create_app(
        {
            "SQLALCHEMY_DATABASE_URI": "sqlite://",
            "JWT_SECRET_KEY": "browser-tests-only-not-a-production-secret",
            "MONGO_CLIENT": mongomock.MongoClient(),
            "REDIS_CLIENT": fakeredis.FakeRedis(decode_responses=True),
            "DEMO_MODE": True,
        }
    )
    with app.app_context():
        upgrade(directory=str(SERVICE / "migrations"))
        seed_demo()
    serve(app, host="127.0.0.1", port=5000, threads=4)


if __name__ == "__main__":
    main()
