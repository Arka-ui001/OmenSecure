"""Run actual migrations rather than relying solely on metadata.create_all."""
import os
import subprocess
import sys
import pytest
from sqlalchemy import create_engine, inspect


def _migrate(url, target):
    subprocess.run([sys.executable,'-m','alembic',*target],env={**os.environ,'DATABASE_URL':url},check=True,capture_output=True,timeout=60)


def test_sqlite_upgrade_downgrade_and_reupgrade(tmp_path):
    url=f'sqlite:///{tmp_path}/migration.db'
    _migrate(url,['upgrade','head'])
    engine=create_engine(url)
    schema=inspect(engine)
    assert 'push_messages' in schema.get_table_names()
    assert 'password_resets' in schema.get_table_names()
    assert 'auth_version' in {c['name'] for c in schema.get_columns('users')}
    assert next(c for c in schema.get_columns('safety_incidents') if c['name']=='journey_id')['nullable']
    engine.dispose()
    _migrate(url,['downgrade','0001_safe_journey_schema'])
    _migrate(url,['upgrade','head'])


@pytest.mark.skipif(not os.getenv('TEST_POSTGRES_URL'),reason='Requires an isolated PostgreSQL test database; CI supplies one')
def test_postgres_migrations():
    url=os.environ['TEST_POSTGRES_URL']
    _migrate(url,['upgrade','head'])
    engine=create_engine(url)
    assert 'push_messages' in inspect(engine).get_table_names()
    engine.dispose()
