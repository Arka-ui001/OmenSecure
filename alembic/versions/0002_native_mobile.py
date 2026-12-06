"""Native mobile accounts, standalone incidents, report ownership and push outbox.

Revision ID: 0002_native_mobile
Revises: 0001_safe_journey_schema
"""
from alembic import op
import sqlalchemy as sa

revision = "0002_native_mobile"
down_revision = "0001_safe_journey_schema"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('users', sa.Column('auth_version', sa.Integer(), nullable=False, server_default='0'))
    with op.batch_alter_table('incident_reports') as batch:
        batch.add_column(sa.Column('user_id', sa.String(36), nullable=True))
        batch.create_foreign_key('fk_report_owner', 'users', ['user_id'], ['id'], ondelete='SET NULL')
        batch.create_index('ix_incident_reports_user_id', ['user_id'])
    for table in ['safety_incidents', 'emergency_notifications']:
        with op.batch_alter_table(table) as batch:
            batch.alter_column('journey_id', existing_type=sa.String(36), nullable=True)
    op.add_column('safety_incidents', sa.Column('location_recorded_at', sa.DateTime(timezone=True), nullable=True))
    op.create_table('push_devices',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('user_id', sa.String(36), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('token', sa.String(256), unique=True, nullable=False),
        sa.Column('platform', sa.String(16), nullable=False),
        sa.Column('enabled', sa.Boolean(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False))
    op.create_index('ix_push_devices_user_id', 'push_devices', ['user_id'])
    op.create_table('push_messages',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('event_id', sa.String(36), nullable=False),
        sa.Column('device_id', sa.String(36), sa.ForeignKey('push_devices.id', ondelete='CASCADE'), nullable=False),
        sa.Column('title', sa.String(120), nullable=False), sa.Column('body', sa.String(500), nullable=False),
        sa.Column('data_json', sa.Text(), nullable=False), sa.Column('status', sa.String(24), nullable=False),
        sa.Column('ticket_id', sa.String(128)), sa.Column('attempts', sa.Integer(), nullable=False),
        sa.Column('error_detail', sa.String(300)),
        sa.Column('next_attempt_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint('event_id', 'device_id', name='uq_push_event_device'))
    op.create_index('ix_push_messages_status', 'push_messages', ['status'])
    op.create_index('ix_push_messages_next_attempt_at', 'push_messages', ['next_attempt_at'])
    op.create_table('password_resets',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('user_id', sa.String(36), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('token_hash', sa.String(64), unique=True, nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('used_at', sa.DateTime(timezone=True)))
    op.create_index('ix_password_resets_user_id', 'password_resets', ['user_id'])


def downgrade():
    for table in ['password_resets', 'push_messages', 'push_devices']:
        op.drop_table(table)
    op.drop_column('safety_incidents', 'location_recorded_at')
    # Standalone incident records cannot be represented by the previous schema.
    op.execute("DELETE FROM emergency_notifications WHERE journey_id IS NULL")
    op.execute("DELETE FROM safety_incidents WHERE journey_id IS NULL")
    for table in ['safety_incidents', 'emergency_notifications']:
        with op.batch_alter_table(table) as batch:
            batch.alter_column('journey_id', existing_type=sa.String(36), nullable=False)
    with op.batch_alter_table('incident_reports') as batch:
        batch.drop_index('ix_incident_reports_user_id')
        batch.drop_constraint('fk_report_owner', type_='foreignkey')
        batch.drop_column('user_id')
    op.drop_column('users', 'auth_version')
