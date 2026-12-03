import json
import logging

from redis import Redis
from redis.exceptions import RedisError

from app.config import settings

logger = logging.getLogger(__name__)
client = Redis.from_url(
    settings.redis_url, socket_connect_timeout=0.3, socket_timeout=0.3, decode_responses=True
)


def get_cached(key: str) -> dict | None:
    try:
        value = client.get(f"warehouse-flow:{key}")
        return json.loads(value) if value else None
    except (RedisError, ValueError):
        return None


def put_cached(key: str, value: dict) -> None:
    try:
        client.setex(f"warehouse-flow:{key}", settings.cache_ttl, json.dumps(value))
    except RedisError:
        logger.warning("Redis unavailable; response computed from database")
