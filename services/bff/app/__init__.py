import os
from datetime import timedelta
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest
from pymongo import MongoClient
from redis import Redis
from sqlalchemy import text
from swagger_ui_bundle import swagger_ui_path
from werkzeug.security import generate_password_hash

from .extensions import api, db, jwt, migrate
from .observability import setup_observability


def create_app(config=None):
    app = Flask(__name__)
    app.config.from_mapping(
        SQLALCHEMY_DATABASE_URI=os.environ.get("DATABASE_URL"),
        SQLALCHEMY_TRACK_MODIFICATIONS=False,
        SQLALCHEMY_ENGINE_OPTIONS={"pool_pre_ping": True},
        JWT_SECRET_KEY=os.environ.get("JWT_SECRET_KEY"),
        JWT_ACCESS_TOKEN_EXPIRES=timedelta(minutes=15),
        JWT_REFRESH_TOKEN_EXPIRES=timedelta(days=1),
        DEMO_MODE=os.environ.get("DEMO_MODE", "false").lower() == "true",
        MONGO_URL=os.environ.get("MONGO_URL", "mongodb://localhost:27017"),
        MONGO_DATABASE="walletguard",
        REDIS_URL=os.environ.get("REDIS_URL", "redis://localhost:6379/0"),
        ETHEREUM_RPC_URL=os.environ.get("ETHEREUM_RPC_URL", ""),
        POLYGON_RPC_URL=os.environ.get("POLYGON_RPC_URL", ""),
        SEPOLIA_RPC_URL=os.environ.get("SEPOLIA_RPC_URL", ""),
        COINGECKO_API_KEY=os.environ.get("COINGECKO_API_KEY", ""),
        WALLETCONNECT_PROJECT_ID=os.environ.get("WALLETCONNECT_PROJECT_ID", ""),
        WALLETGUARD_REGISTRY_ADDRESS=os.environ.get("WALLETGUARD_REGISTRY_ADDRESS", ""),
        LOCAL_EVM_RPC_URL=os.environ.get("LOCAL_EVM_RPC_URL", ""),
        LOCAL_REGISTRY_DEPLOYMENT_PATH=os.environ.get("LOCAL_REGISTRY_DEPLOYMENT_PATH", ""),
        ETHERSCAN_API_KEY=os.environ.get("ETHERSCAN_API_KEY", ""),
        OPENAI_API_KEY=os.environ.get("OPENAI_API_KEY", ""),
        OPENAI_MODEL=os.environ.get("OPENAI_MODEL", "gpt-6.3-astra"),
        BLOCKLISTED_CONTRACTS=[
            address.strip().lower()
            for address in os.environ.get("BLOCKLISTED_CONTRACTS", "").split(",")
            if address.strip()
        ],
        API_TITLE="WalletGuard BFF",
        API_VERSION="0.2.0",
        OPENAPI_VERSION="3.0.3",
        OPENAPI_URL_PREFIX="/",
        OPENAPI_JSON_PATH="openapi.json",
        OPENAPI_SWAGGER_UI_PATH="/docs",
        OPENAPI_SWAGGER_UI_URL="/swagger-assets/",
        OPENAPI_SWAGGER_UI_CONFIG={"validatorUrl": None},
        API_SPEC_OPTIONS={"security": [{"bearerAuth": []}]},
        MAX_CONTENT_LENGTH=16 * 1024,
    )
    if config:
        app.config.update(config)
    if not app.config.get("JWT_SECRET_KEY") or len(app.config["JWT_SECRET_KEY"]) < 32:
        raise RuntimeError("JWT_SECRET_KEY must contain at least 32 characters.")
    if not app.config.get("SQLALCHEMY_DATABASE_URI"):
        raise RuntimeError("DATABASE_URL is required; use MySQL in Docker Compose.")
    app.config["DUMMY_PASSWORD_HASH"] = generate_password_hash("not-an-account-password")
    db.init_app(app)
    migrate.init_app(
        app,
        db,
        compare_type=True,
        directory=str(Path(__file__).resolve().parents[1] / "migrations"),
    )
    jwt.init_app(app)
    api.init_app(app)
    mongo_client = app.config.get("MONGO_CLIENT")
    if mongo_client is None:
        mongo_client = MongoClient(app.config["MONGO_URL"], serverSelectionTimeoutMS=2000)
    app.extensions["mongo_db"] = mongo_client[app.config["MONGO_DATABASE"]]
    redis_client = app.config.get("REDIS_CLIENT")
    if redis_client is None:
        redis_client = Redis.from_url(
            app.config["REDIS_URL"],
            socket_connect_timeout=2,
            socket_timeout=2,
            decode_responses=True,
        )
    app.extensions["redis"] = redis_client
    setup_observability(app)

    @app.after_request
    def native_cors(response):
        origin = request.headers.get("Origin")
        if origin in ("capacitor://localhost", "https://localhost", "http://localhost"):
            response.headers["Access-Control-Allow-Origin"] = origin
            response.headers["Vary"] = "Origin"
            response.headers["Access-Control-Allow-Headers"] = (
                "Authorization, Content-Type, Last-Event-ID"
            )
            response.headers["Access-Control-Allow-Methods"] = (
                "GET, POST, PUT, PATCH, DELETE, OPTIONS"
            )
        return response

    from .alert_routes import alerts
    from .assistant_routes import assistant
    from .feature_routes import features
    from .p2_routes import p2
    from .registry_routes import registry
    from .routes import auth, portfolio, wallets
    from .seed import seed_demo_command

    api.register_blueprint(auth)
    api.register_blueprint(wallets)
    api.register_blueprint(portfolio)
    api.register_blueprint(p2)
    api.register_blueprint(features)
    api.register_blueprint(alerts)
    api.register_blueprint(assistant)
    api.register_blueprint(registry)
    # flask-smorest's JWT decorators do not automatically document security schemes.
    api.spec.components.security_scheme(
        "bearerAuth", {"type": "http", "scheme": "bearer", "bearerFormat": "JWT"}
    )
    app.cli.add_command(seed_demo_command)

    @app.get("/swagger-assets/<path:filename>")
    def swagger_assets(filename):
        return send_from_directory(swagger_ui_path, filename)

    @app.get("/health/live")
    def live():
        return {"status": "ok", "service": "bff"}

    @app.get("/health/ready")
    def ready():
        checks = {}
        operations = {
            "mysql": lambda: db.session.execute(text("SELECT 1")),
            "mongodb": lambda: app.extensions["mongo_db"].command("ping"),
            "redis": lambda: app.extensions["redis"].ping(),
        }
        for name, operation in operations.items():
            try:
                operation()
                checks[name] = "ok"
            except Exception:
                app.logger.warning("dependency_unavailable", extra={"data": {"dependency": name}})
                checks[name] = "unavailable"
        healthy = all(value == "ok" for value in checks.values())
        return jsonify(
            status="ok" if healthy else "degraded", checks=checks
        ), 200 if healthy else 503

    @app.get("/metrics")
    def metrics():
        return app.response_class(generate_latest(), content_type=CONTENT_TYPE_LATEST)

    return app
