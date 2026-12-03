"""Backup consistente do banco SQLite."""
import pytest

import database
from tests.conftest import make_data


def test_backup_contains_committed_state_and_refuses_overwrite(ctx, tmp_path):
    ctx.write_data(make_data(projects=[{'id': 'p1'}]))
    destination = tmp_path / 'backup.sqlite3'
    database.backup(destination)
    conn = database.connect(destination)
    try:
        assert conn.execute("SELECT id FROM records WHERE collection='projects'").fetchone()[0] == 'p1'
    finally:
        conn.close()
    with pytest.raises(FileExistsError):
        database.backup(destination)


def test_cli_backup_command(ctx, tmp_path):
    destination = tmp_path / 'cli.sqlite3'
    result = ctx.app.test_cli_runner().invoke(args=['backup-db', '--output', str(destination)])
    assert result.exit_code == 0 and destination.exists()


def test_startup_removes_records_of_removed_screens(ctx):
    conn = database.get_db()
    conn.execute("INSERT INTO records VALUES ('uml', 'u1', '{}')")
    conn.execute("INSERT INTO records VALUES ('items', 'i1', '{\"id\": \"i1\"}')")
    conn.commit()
    database.initialize(ctx.app.config['DATABASE'])
    kinds = {row[0] for row in conn.execute('SELECT collection FROM records')}
    assert kinds == {'items'}
