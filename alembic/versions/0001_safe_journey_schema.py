"""Initial PostgreSQL schema for Safe Journey Monitoring and OMEN SECURE.

Revision ID: 0001_safe_journey_schema
Revises:
Create Date: 2026-12-04
"""

from alembic import op
import sqlalchemy as sa

revision = "0001_safe_journey_schema"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False, unique=True),
        sa.Column("phone", sa.String(length=32), nullable=True),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column("role", sa.String(length=20), nullable=False, server_default="user"),
        sa.Column("notify_on_arrival", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_users_email", "users", ["email"], unique=True)

    op.create_table(
        "emergency_contacts",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("phone", sa.String(length=32), nullable=False),
        sa.Column("relationship_label", sa.String(length=60), nullable=True),
        sa.Column("verified", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("verification_code_hash", sa.String(length=255), nullable=True),
        sa.Column("verification_expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "phone", name="uq_contact_user_phone"),
    )
    op.create_index("ix_emergency_contacts_user_id", "emergency_contacts", ["user_id"])
    op.create_index("ix_contacts_user_verified", "emergency_contacts", ["user_id", "verified"])

    op.create_table(
        "safe_journeys",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("state", sa.String(length=32), nullable=False),
        sa.Column("start_lat", sa.Float(), nullable=False),
        sa.Column("start_lon", sa.Float(), nullable=False),
        sa.Column("start_accuracy_m", sa.Float(), nullable=True),
        sa.Column("start_is_manual", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("dest_lat", sa.Float(), nullable=False),
        sa.Column("dest_lon", sa.Float(), nullable=False),
        sa.Column("dest_label", sa.String(length=255), nullable=True),
        sa.Column("travel_hour", sa.Integer(), nullable=False, server_default="21"),
        sa.Column("notify_contacts_on_arrival", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("consent_confirmed", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("consent_confirmed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("consecutive_deviation_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("consecutive_arrival_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("deviation_suppressed_until_recalc", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("arrival_prompt_shown", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_location_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_safe_journeys_user_id", "safe_journeys", ["user_id"])
    op.create_index("ix_safe_journeys_state", "safe_journeys", ["state"])
    op.create_index("ix_journeys_user_state", "safe_journeys", ["user_id", "state"])

    op.create_table(
        "journey_routes",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("journey_id", sa.String(length=36), sa.ForeignKey("safe_journeys.id", ondelete="CASCADE"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("route_label", sa.String(length=64), nullable=False),
        sa.Column("coordinates_json", sa.Text(), nullable=False),
        sa.Column("segments_json", sa.Text(), nullable=False),
        sa.Column("distance_m", sa.Float(), nullable=False),
        sa.Column("estimated_duration_s", sa.Integer(), nullable=False),
        sa.Column("mean_predicted_risk", sa.Float(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_journey_routes_journey_id", "journey_routes", ["journey_id"])
    op.create_index("ix_routes_journey_active", "journey_routes", ["journey_id", "is_active"])

    op.create_table(
        "journey_locations",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("journey_id", sa.String(length=36), sa.ForeignKey("safe_journeys.id", ondelete="CASCADE"), nullable=False),
        sa.Column("latitude", sa.Float(), nullable=False),
        sa.Column("longitude", sa.Float(), nullable=False),
        sa.Column("accuracy_m", sa.Float(), nullable=False),
        sa.Column("speed_mps", sa.Float(), nullable=True),
        sa.Column("heading_deg", sa.Float(), nullable=True),
        sa.Column("distance_to_route_m", sa.Float(), nullable=False),
        sa.Column("is_accurate", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_journey_locations_journey_id", "journey_locations", ["journey_id"])
    op.create_index("ix_locations_journey_recorded", "journey_locations", ["journey_id", "recorded_at"])
    op.create_index("ix_locations_expires_at", "journey_locations", ["expires_at"])

    op.create_table(
        "safety_incidents",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("journey_id", sa.String(length=36), sa.ForeignKey("safe_journeys.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("trigger_type", sa.String(length=32), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("idempotency_key", sa.String(length=128), nullable=False, unique=True),
        sa.Column("trigger_lat", sa.Float(), nullable=False),
        sa.Column("trigger_lon", sa.Float(), nullable=False),
        sa.Column("timeout_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("safety_confirmed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("escalated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_safety_incidents_journey_id", "safety_incidents", ["journey_id"])
    op.create_index("ix_safety_incidents_user_id", "safety_incidents", ["user_id"])
    op.create_index("ix_incidents_status_timeout", "safety_incidents", ["status", "timeout_at"])

    op.create_table(
        "emergency_notifications",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("incident_id", sa.String(length=36), sa.ForeignKey("safety_incidents.id", ondelete="CASCADE"), nullable=False),
        sa.Column("journey_id", sa.String(length=36), sa.ForeignKey("safe_journeys.id", ondelete="CASCADE"), nullable=False),
        sa.Column("contact_id", sa.String(length=36), sa.ForeignKey("emergency_contacts.id", ondelete="SET NULL"), nullable=True),
        sa.Column("channel", sa.String(length=16), nullable=False),
        sa.Column("recipient", sa.String(length=64), nullable=False),
        sa.Column("message_body", sa.Text(), nullable=False),
        sa.Column("provider_name", sa.String(length=64), nullable=False),
        sa.Column("provider_message_id", sa.String(length=128), nullable=True),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("error_detail", sa.Text(), nullable=True),
        sa.Column("attempt_count", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("incident_id", "channel", "recipient", name="uq_notification_idempotent"),
    )
    op.create_index("ix_emergency_notifications_incident_id", "emergency_notifications", ["incident_id"])
    op.create_index("ix_emergency_notifications_journey_id", "emergency_notifications", ["journey_id"])

    op.create_table(
        "journey_events",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("journey_id", sa.String(length=36), sa.ForeignKey("safe_journeys.id", ondelete="CASCADE"), nullable=False),
        sa.Column("event_type", sa.String(length=64), nullable=False),
        sa.Column("from_state", sa.String(length=32), nullable=True),
        sa.Column("to_state", sa.String(length=32), nullable=True),
        sa.Column("actor", sa.String(length=32), nullable=False, server_default="USER"),
        sa.Column("detail_json", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_journey_events_journey_id", "journey_events", ["journey_id"])
    op.create_index("ix_events_journey_created", "journey_events", ["journey_id", "created_at"])

    op.create_table(
        "incident_reports",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("category", sa.String(length=120), nullable=False),
        sa.Column("lat", sa.Float(), nullable=False),
        sa.Column("lon", sa.Float(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="Pending"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_incident_reports_status", "incident_reports", ["status"])


def downgrade() -> None:
    op.drop_table("incident_reports")
    op.drop_table("journey_events")
    op.drop_table("emergency_notifications")
    op.drop_table("safety_incidents")
    op.drop_table("journey_locations")
    op.drop_table("journey_routes")
    op.drop_table("safe_journeys")
    op.drop_table("emergency_contacts")
    op.drop_table("users")
