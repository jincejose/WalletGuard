"""Browser-test server ONLY: uses SQLite, mongomock and fakeredis, not real databases."""

import os
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import fakeredis
import mongomock
from flask_migrate import upgrade
from waitress import serve

SERVICE = Path(__file__).resolve().parents[1] / "services" / "bff"
sys.path.insert(0, str(SERVICE))

from app import create_app  # noqa: E402
from app.seed import seed_demo  # noqa: E402


def main():
    temporary = TemporaryDirectory(prefix="walletguard-browser-")
    app = create_app(
        {
            "SQLALCHEMY_DATABASE_URI": f"sqlite:///{(Path(temporary.name) / 'browser.db').as_posix()}",
            "JWT_SECRET_KEY": "browser-tests-only-not-a-production-secret",
            "MONGO_CLIENT": mongomock.MongoClient(),
            "REDIS_CLIENT": fakeredis.FakeRedis(decode_responses=True),
            "DEMO_MODE": True,
        }
    )
    with app.app_context():
        upgrade(directory=str(SERVICE / "migrations"))
        seed_demo()
    try:
        serve(
            app,
            host="127.0.0.1",
            port=int(os.environ.get("E2E_BFF_PORT", "5000")),
            threads=16,
        )
    finally:
        temporary.cleanup()


if __name__ == "__main__":
    main()
