import json
import time

from flask import current_app, g
from redis.exceptions import RedisError

from .observability import CACHE, CACHE_LATENCY


def cached(namespace, key, loader, ttl=20):
    redis = current_app.extensions["redis"]
    started = time.perf_counter()
    result = "miss"
    value = None
    try:
        raw = redis.get(key)
        if raw is not None:
            value = json.loads(raw)
            result = "hit"
    except (RedisError, ValueError):
        result = "unavailable"
    if value is None:
        value = loader()
        try:
            redis.setex(key, ttl, json.dumps(value))
        except RedisError:
            result = "unavailable"
    elapsed = time.perf_counter() - started
    CACHE.labels(namespace, result).inc()
    CACHE_LATENCY.labels(namespace).observe(elapsed)
    current_app.logger.info(
        "cache_lookup",
        extra={
            "data": {
                "namespace": namespace,
                "result": result,
                "latency_ms": round(elapsed * 1000, 2),
                "correlation_id": getattr(g, "correlation_id", "cli"),
            }
        },
    )
    return value
