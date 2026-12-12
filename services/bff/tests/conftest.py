import fakeredis
import mongomock
import pytest
from flask_migrate import upgrade

from app import create_app
from app.extensions import db


@pytest.fixture()
def app(tmp_path):
    application = create_app(
        {
            "TESTING": True,
            "SQLALCHEMY_DATABASE_URI": f"sqlite:///{(tmp_path / 'test.db').as_posix()}",
            "JWT_SECRET_KEY": "test-only-secret-that-is-at-least-32-characters",
            "MONGO_CLIENT": mongomock.MongoClient(),
            "REDIS_CLIENT": fakeredis.FakeRedis(decode_responses=True),
            "DEMO_MODE": True,
            "ETHEREUM_RPC_URL": "",
            "POLYGON_RPC_URL": "",
            "SEPOLIA_RPC_URL": "",
        }
    )
    with application.app_context():
        upgrade()
    yield application
    with application.app_context():
        db.session.remove()
        db.engine.dispose()


@pytest.fixture()
def client(app):
    return app.test_client()


@pytest.fixture()
def credentials():
    return {"email": "owner@example.com", "password": "an-app-password-123!"}


@pytest.fixture()
def headers(client, credentials):
    response = client.post("/api/v1/auth/register", json=credentials)
    assert response.status_code == 201
    return {"Authorization": f"Bearer {response.json['access_token']}"}
