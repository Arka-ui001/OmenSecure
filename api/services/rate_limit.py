"""Durable DB-backed rate limiting and client IP extraction."""

from __future__ import annotations

import hashlib
from datetime import datetime, timedelta, timezone
from fastapi import HTTPException, Request, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from api.models import RateLimitBucket


def _utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def client_ip(request: Request | None) -> str:
    if request is None:
        return "local"
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        first = forwarded.split(",")[0].strip()
        if first:
            return first[:64]
    if request.client and request.client.host:
        return request.client.host[:64]
    return "unknown"


def _bucket_id(scope: str, subject: str) -> str:
    digest = hashlib.sha256(subject.encode("utf-8")).hexdigest()[:32]
    return f"{scope}:{digest}"[:160]


def enforce_rate_limit(
    db: Session,
    *,
    scope: str,
    subject: str,
    limit: int,
    window_seconds: int,
    detail: str = "Too many requests. Please wait before trying again.",
) -> None:
    """Increment durable bucket and raise 429 if limit is exceeded within window_seconds."""
    now = datetime.now(timezone.utc)
    key = _bucket_id(scope, subject)
    bucket = db.scalar(
        select(RateLimitBucket).where(RateLimitBucket.bucket_key == key).with_for_update()
    )
    if bucket is None:
        db.add(RateLimitBucket(bucket_key=key, window_start=now, count=1, updated_at=now))
        db.flush()
        return

    window_start = _utc(bucket.window_start)
    if (now - window_start).total_seconds() >= window_seconds:
        bucket.window_start = now
        bucket.count = 1
        bucket.updated_at = now
        db.flush()
        return

    if bucket.count >= limit:
        retry_after = max(1, int(window_seconds - (now - window_start).total_seconds()))
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=detail,
            headers={"Retry-After": str(retry_after)},
        )

    bucket.count += 1
    bucket.updated_at = now
    db.flush()


def purge_expired_rate_limits(db: Session, *, max_age_hours: int = 24, now: datetime | None = None) -> int:
    cutoff = (now or datetime.now(timezone.utc)) - timedelta(hours=max_age_hours)
    res = db.execute(
        delete(RateLimitBucket)
        .where(RateLimitBucket.updated_at <= cutoff)
        .execution_options(synchronize_session=False)
    )
    return int(res.rowcount or 0)
