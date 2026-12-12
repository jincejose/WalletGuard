import json
import logging
import time
import uuid

from flask import g, request
from prometheus_client import Counter, Gauge, Histogram

REQUESTS = Counter(
    "walletguard_http_requests_total", "HTTP responses", ["method", "route", "status"]
)
LATENCY = Histogram("walletguard_http_request_seconds", "HTTP latency", ["route"])
CACHE = Counter("walletguard_cache_requests_total", "Cache lookups", ["namespace", "result"])
CACHE_LATENCY = Histogram("walletguard_cache_lookup_seconds", "Cache lookup time", ["namespace"])
DEMO_ALERT = Gauge("walletguard_demo_alert", "Judge-triggered operational alert (1=active)")


class JsonFormatter(logging.Formatter):
    def format(self, record):
        return json.dumps(
            {
                "level": record.levelname,
                "message": record.getMessage(),
                **getattr(record, "data", {}),
            }
        )


def setup_observability(app):
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    app.logger.handlers = [handler]
    app.logger.setLevel(logging.INFO)

    @app.before_request
    def start_request():
        # Generate a trusted ID rather than reflecting arbitrary request header content into logs.
        g.correlation_id = str(uuid.uuid4())
        g.started = time.perf_counter()

    @app.after_request
    def finish_request(response):
        elapsed = time.perf_counter() - g.started
        route = request.url_rule.rule if request.url_rule else "unmatched"
        REQUESTS.labels(request.method, route, response.status_code).inc()
        LATENCY.labels(route).observe(elapsed)
        response.headers["X-Correlation-ID"] = g.correlation_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        if request.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        if response.is_json and response.status_code >= 400:
            payload = response.get_json()
            payload["correlation_id"] = g.correlation_id
            response.set_data(app.json.dumps(payload))
        app.logger.info(
            "http_request",
            extra={
                "data": {
                    "correlation_id": g.correlation_id,
                    "method": request.method,
                    "route": route,
                    "status": response.status_code,
                    "latency_ms": round(elapsed * 1000, 2),
                }
            },
        )
        return response
