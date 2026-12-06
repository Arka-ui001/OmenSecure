"""Verified contacts can opt in/out of emergency notification recipients.

Revision ID: 0003_contact_preferences
Revises: 0002_native_mobile
"""
from alembic import op
import sqlalchemy as sa
revision='0003_contact_preferences'
down_revision='0002_native_mobile'
branch_labels=None
depends_on=None


def upgrade():
    op.add_column('emergency_contacts',sa.Column('notification_enabled',sa.Boolean(),nullable=False,server_default=sa.true()))


def downgrade():
    op.drop_column('emergency_contacts','notification_enabled')
