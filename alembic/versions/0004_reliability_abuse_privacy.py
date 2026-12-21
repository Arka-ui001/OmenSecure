"""Transactional SMS/voice outbox, OTP abuse controls, rate limiting, and incident location retention.

Revision ID: 0004_reliability_abuse_privacy
Revises: 0003_contact_preferences
"""

from alembic import op
import sqlalchemy as sa

revision = "0004_reliability_abuse_privacy"
down_revision = "0003_contact_preferences"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("emergency_contacts") as batch:
        batch.add_column(sa.Column("verification_attempts", sa.Integer(), nullable=False, server_default="0"))
        batch.add_column(sa.Column("verification_locked_until", sa.DateTime(timezone=True), nullable=True))
        batch.add_column(sa.Column("verification_last_sent_at", sa.DateTime(timezone=True), nullable=True))

    with op.batch_alter_table("safety_incidents") as batch:
        batch.alter_column("trigger_lat", existing_type=sa.Float(), nullable=True)
        batch.alter_column("trigger_lon", existing_type=sa.Float(), nullable=True)
        batch.add_column(sa.Column("location_purged_at", sa.DateTime(timezone=True), nullable=True))

    with op.batch_alter_table("emergency_notifications") as batch:
        batch.add_column(sa.Column("max_attempts", sa.Integer(), nullable=False, server_default="5"))
        batch.add_column(sa.Column("idempotency_key", sa.String(length=160), nullable=True))
        batch.add_column(sa.Column("next_attempt_at", sa.DateTime(timezone=True), nullable=True))
        batch.add_column(sa.Column("claimed_at", sa.DateTime(timezone=True), nullable=True))
        batch.add_column(sa.Column("claimed_by", sa.String(length=64), nullable=True))
        batch.add_column(sa.Column("delivered_at", sa.DateTime(timezone=True), nullable=True))
        batch.add_column(sa.Column("last_callback_at", sa.DateTime(timezone=True), nullable=True))
        batch.add_column(sa.Column("last_callback_raw_status", sa.String(length=64), nullable=True))

    op.create_index("ix_emergency_notifications_next_attempt", "emergency_notifications", ["next_attempt_at"])
    op.create_index("ix_emergency_notifications_idempotency_key", "emergency_notifications", ["idempotency_key"], unique=True)

    op.create_table(
        "rate_limit_buckets",
        sa.Column("bucket_key", sa.String(length=160), primary_key=True),
        sa.Column("window_start", sa.DateTime(timezone=True), nullable=False),
        sa.Column("count", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade():
    op.drop_table("rate_limit_buckets")
    op.drop_index("ix_emergency_notifications_idempotency_key", table_name="emergency_notifications")
    op.drop_index("ix_emergency_notifications_next_attempt", table_name="emergency_notifications")

    with op.batch_alter_table("emergency_notifications") as batch:
        batch.drop_column("last_callback_raw_status")
        batch.drop_column("last_callback_at")
        batch.drop_column("delivered_at")
        batch.drop_column("claimed_by")
        batch.drop_column("claimed_at")
        batch.drop_column("next_attempt_at")
        batch.drop_column("idempotency_key")
        batch.drop_column("max_attempts")

    with op.batch_alter_table("safety_incidents") as batch:
        batch.drop_column("location_purged_at")
        batch.alter_column("trigger_lon", existing_type=sa.Float(), nullable=False)
        batch.alter_column("trigger_lat", existing_type=sa.Float(), nullable=False)

    with op.batch_alter_table("emergency_contacts") as batch:
        batch.drop_column("verification_last_sent_at")
        batch.drop_column("verification_locked_until")
        batch.drop_column("verification_attempts")
