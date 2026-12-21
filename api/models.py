"""PostgreSQL relational models for Safe Journey Monitoring and OMEN SECURE."""

from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from uuid import uuid4

from sqlalchemy import (
    Boolean,
    DateTime,
    Enum as SAEnum,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from api.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _uuid_str() -> str:
    return str(uuid4())


class JourneyState(str, Enum):
    CREATED = "CREATED"
    ACTIVE = "ACTIVE"
    DEVIATION_CHECK = "DEVIATION_CHECK"
    EMERGENCY_PENDING = "EMERGENCY_PENDING"
    ESCALATING = "ESCALATING"
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"
    CONNECTION_LOST = "CONNECTION_LOST"


class IncidentTriggerType(str, Enum):
    DEVIATION_TIMEOUT = "DEVIATION_TIMEOUT"
    DEVIATION_DETECTED = "DEVIATION_DETECTED"
    USER_SOS = "USER_SOS"
    UNUSUAL_STOP = "UNUSUAL_STOP"


class IncidentStatus(str, Enum):
    OPEN = "OPEN"
    CONFIRMED_SAFE = "CONFIRMED_SAFE"
    ESCALATING = "ESCALATING"
    RESOLVED = "RESOLVED"
    CANCELLED = "CANCELLED"


class NotificationChannel(str, Enum):
    SMS = "SMS"
    CALL = "CALL"


class NotificationStatus(str, Enum):
    PENDING = "PENDING"
    ACCEPTED = "ACCEPTED"
    DELIVERED = "DELIVERED"
    FAILED = "FAILED"
    DEVICE_ACTION_REQUIRED = "DEVICE_ACTION_REQUIRED"
    NOT_CONFIGURED = "NOT_CONFIGURED"
    UNKNOWN = "UNKNOWN"


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False, unique=True, index=True)
    phone: Mapped[str | None] = mapped_column(String(32), nullable=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    auth_version: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False, default="user")
    notify_on_arrival: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)

    contacts: Mapped[list["EmergencyContact"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    journeys: Mapped[list["SafeJourney"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )


class EmergencyContact(Base):
    __tablename__ = "emergency_contacts"
    __table_args__ = (
        UniqueConstraint("user_id", "phone", name="uq_contact_user_phone"),
        Index("ix_contacts_user_verified", "user_id", "verified"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    phone: Mapped[str] = mapped_column(String(32), nullable=False)
    relationship_label: Mapped[str | None] = mapped_column(String(60), nullable=True)
    notification_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    verification_code_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    verification_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    verification_attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    verification_locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    verification_last_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow
    )

    user: Mapped["User"] = relationship(back_populates="contacts")


class SafeJourney(Base):
    __tablename__ = "safe_journeys"
    __table_args__ = (
        Index("ix_journeys_user_state", "user_id", "state"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    state: Mapped[JourneyState] = mapped_column(
        SAEnum(JourneyState, native_enum=False, length=32),
        nullable=False,
        default=JourneyState.CREATED,
        index=True,
    )
    start_lat: Mapped[float] = mapped_column(Float, nullable=False)
    start_lon: Mapped[float] = mapped_column(Float, nullable=False)
    start_accuracy_m: Mapped[float | None] = mapped_column(Float, nullable=True)
    start_is_manual: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    dest_lat: Mapped[float] = mapped_column(Float, nullable=False)
    dest_lon: Mapped[float] = mapped_column(Float, nullable=False)
    dest_label: Mapped[str | None] = mapped_column(String(255), nullable=True)
    travel_hour: Mapped[int] = mapped_column(Integer, nullable=False, default=21)
    notify_contacts_on_arrival: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    consent_confirmed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    consent_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    consecutive_deviation_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    consecutive_arrival_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    deviation_suppressed_until_recalc: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    arrival_prompt_shown: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_location_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow
    )

    user: Mapped["User"] = relationship(back_populates="journeys")
    routes: Mapped[list["JourneyRoute"]] = relationship(
        back_populates="journey", cascade="all, delete-orphan"
    )
    locations: Mapped[list["JourneyLocation"]] = relationship(
        back_populates="journey", cascade="all, delete-orphan"
    )
    incidents: Mapped[list["SafetyIncident"]] = relationship(
        back_populates="journey", cascade="all, delete-orphan"
    )
    events: Mapped[list["JourneyEvent"]] = relationship(
        back_populates="journey", cascade="all, delete-orphan"
    )


class JourneyRoute(Base):
    __tablename__ = "journey_routes"
    __table_args__ = (
        Index("ix_routes_journey_active", "journey_id", "is_active"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    journey_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("safe_journeys.id", ondelete="CASCADE"), nullable=False, index=True
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    route_label: Mapped[str] = mapped_column(String(64), nullable=False)
    coordinates_json: Mapped[str] = mapped_column(Text, nullable=False)
    segments_json: Mapped[str] = mapped_column(Text, nullable=False)
    distance_m: Mapped[float] = mapped_column(Float, nullable=False)
    estimated_duration_s: Mapped[int] = mapped_column(Integer, nullable=False)
    mean_predicted_risk: Mapped[float] = mapped_column(Float, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)

    journey: Mapped["SafeJourney"] = relationship(back_populates="routes")


class JourneyLocation(Base):
    __tablename__ = "journey_locations"
    __table_args__ = (
        Index("ix_locations_journey_recorded", "journey_id", "recorded_at"),
        Index("ix_locations_expires_at", "expires_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    journey_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("safe_journeys.id", ondelete="CASCADE"), nullable=False, index=True
    )
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    accuracy_m: Mapped[float] = mapped_column(Float, nullable=False)
    speed_mps: Mapped[float | None] = mapped_column(Float, nullable=True)
    heading_deg: Mapped[float | None] = mapped_column(Float, nullable=True)
    distance_to_route_m: Mapped[float] = mapped_column(Float, nullable=False)
    is_accurate: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    journey: Mapped["SafeJourney"] = relationship(back_populates="locations")


class SafetyIncident(Base):
    __tablename__ = "safety_incidents"
    __table_args__ = (
        Index("ix_incidents_status_timeout", "status", "timeout_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    journey_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("safe_journeys.id", ondelete="CASCADE"), nullable=True, index=True
    )
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    trigger_type: Mapped[IncidentTriggerType] = mapped_column(
        SAEnum(IncidentTriggerType, native_enum=False, length=32), nullable=False
    )
    status: Mapped[IncidentStatus] = mapped_column(
        SAEnum(IncidentStatus, native_enum=False, length=32),
        nullable=False,
        default=IncidentStatus.OPEN,
    )
    idempotency_key: Mapped[str] = mapped_column(String(128), nullable=False, unique=True)
    trigger_lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    trigger_lon: Mapped[float | None] = mapped_column(Float, nullable=True)
    location_recorded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    location_purged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    timeout_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    safety_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    escalated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)

    journey: Mapped["SafeJourney"] = relationship(back_populates="incidents")
    notifications: Mapped[list["EmergencyNotification"]] = relationship(
        back_populates="incident", cascade="all, delete-orphan"
    )


class EmergencyNotification(Base):
    __tablename__ = "emergency_notifications"
    __table_args__ = (
        UniqueConstraint("incident_id", "channel", "recipient", name="uq_notification_idempotent"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    incident_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("safety_incidents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    journey_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("safe_journeys.id", ondelete="CASCADE"), nullable=True, index=True
    )
    contact_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("emergency_contacts.id", ondelete="SET NULL"), nullable=True
    )
    channel: Mapped[NotificationChannel] = mapped_column(
        SAEnum(NotificationChannel, native_enum=False, length=16), nullable=False
    )
    recipient: Mapped[str] = mapped_column(String(64), nullable=False)
    message_body: Mapped[str] = mapped_column(Text, nullable=False)
    provider_name: Mapped[str] = mapped_column(String(64), nullable=False)
    provider_message_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    status: Mapped[NotificationStatus] = mapped_column(
        SAEnum(NotificationStatus, native_enum=False, length=32), nullable=False
    )
    error_detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    attempt_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    max_attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=5)
    idempotency_key: Mapped[str | None] = mapped_column(String(160), nullable=True, unique=True)
    next_attempt_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)
    claimed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    claimed_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_callback_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_callback_raw_status: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow
    )

    incident: Mapped["SafetyIncident"] = relationship(back_populates="notifications")


class JourneyEvent(Base):
    __tablename__ = "journey_events"
    __table_args__ = (
        Index("ix_events_journey_created", "journey_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    journey_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("safe_journeys.id", ondelete="CASCADE"), nullable=False, index=True
    )
    event_type: Mapped[str] = mapped_column(String(64), nullable=False)
    from_state: Mapped[str | None] = mapped_column(String(32), nullable=True)
    to_state: Mapped[str | None] = mapped_column(String(32), nullable=True)
    actor: Mapped[str] = mapped_column(String(32), nullable=False, default="USER")
    detail_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)

    journey: Mapped["SafeJourney"] = relationship(back_populates="events")


class IncidentReport(Base):
    __tablename__ = "incident_reports"

    user_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    category: Mapped[str] = mapped_column(String(120), nullable=False)
    lat: Mapped[float] = mapped_column(Float, nullable=False)
    lon: Mapped[float] = mapped_column(Float, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="Pending", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)


class PushDevice(Base):
    __tablename__ = "push_devices"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token: Mapped[str] = mapped_column(String(256), unique=True)
    platform: Mapped[str] = mapped_column(String(16))
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class PushMessage(Base):
    __tablename__ = "push_messages"
    __table_args__ = (UniqueConstraint("event_id", "device_id", name="uq_push_event_device"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    event_id: Mapped[str] = mapped_column(String(36))
    device_id: Mapped[str] = mapped_column(String(36), ForeignKey("push_devices.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(120))
    body: Mapped[str] = mapped_column(String(500))
    data_json: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(24), default="PENDING", index=True)
    ticket_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    error_detail: Mapped[str | None] = mapped_column(String(300), nullable=True)
    next_attempt_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class PasswordReset(Base):
    __tablename__ = "password_resets"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid_str)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class RateLimitBucket(Base):
    __tablename__ = "rate_limit_buckets"
    bucket_key: Mapped[str] = mapped_column(String(160), primary_key=True)
    window_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)
