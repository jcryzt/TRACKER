"""The legacy merge is only used during explicit, offline migration."""
import json

import pytest
import database
from migration import merge_json, import_json
from tests.conftest import make_data, make_config, MEMBRO


def replica(folder, filename, payload):
    folder.mkdir(parents=True, exist_ok=True)
    (folder / filename).write_text(json.dumps(payload), encoding='utf-8')


def empty_target():
    conn = database.get_db()
    conn.execute('DELETE FROM records')
    conn.execute('DELETE FROM settings')


def test_merge_prefers_newest_and_respects_deletions(tmp_path):
    replica(tmp_path, 'tracker_a_data.json', make_data(ts_offset=-60,
        projects=[{'id': 'p1'}], items=[{'id': 'i1', 'title': 'Old'}, {'id': 'deleted'}]))
    replica(tmp_path / 'kit', 'tracker_b_data.json', make_data(
        items=[{'id': 'i1', 'title': 'New'}], _deleted={'items': ['deleted']}))
    state, cfg, snapshots, count = merge_json(tmp_path)
    assert count == 2
    assert state['items'] == [{'id': 'i1', 'title': 'New'}]
    assert state['projects'] == [{'id': 'p1'}]


def test_deleted_project_suppresses_children_from_offline_replica(tmp_path):
    replica(tmp_path, 'tracker_a_data.json', make_data(_deleted={'projects': ['p1']}))
    replica(tmp_path, 'tracker_b_data.json', make_data(ts_offset=60,
        projects=[{'id': 'p1'}], uml=[{'id': 'u1', 'project_id': 'p1'}]))
    state, *_ = merge_json(tmp_path)
    assert state['projects'] == [] and state['uml'] == []


def test_kit_replica_takes_precedence_over_same_root_filename(tmp_path):
    replica(tmp_path, 'tracker_a_data.json', make_data(items=[{'id': 'root'}]))
    replica(tmp_path / 'kit', 'tracker_a_data.json', make_data(items=[{'id': 'kit'}]))
    assert merge_json(tmp_path)[0]['items'] == [{'id': 'kit'}]


def test_migration_dry_run_then_apply_and_refuse_second_import(ctx, tmp_path):
    source = tmp_path / 'legacy'
    replica(source, 'tracker_test_data.json', make_data(projects=[{'id': 'p1'}]))
    cfg = make_config(usuarios=[{'email': MEMBRO['email'], 'papel': 'membro'}])
    replica(source, 'config.json', cfg)
    empty_target()
    assert import_json(source)['applied'] is False
    assert database.read_state()['projects'] == []
    before = (source / 'tracker_test_data.json').read_bytes()
    assert import_json(source, apply=True)['applied'] is True
    assert database.read_state()['projects'] == [{'id': 'p1'}]
    assert database.setting('permissions') == cfg
    assert (source / 'tracker_test_data.json').read_bytes() == before
    with pytest.raises(ValueError):
        import_json(source, apply=True)


def test_migration_aborts_without_partial_writes(ctx, tmp_path, monkeypatch):
    source = tmp_path / 'legacy'
    replica(source, 'tracker_test_data.json', make_data(projects=[{'id': 'p1'}]))
    empty_target()
    def fail(data):
        database.set_setting('partial', True)
        raise OSError('simulated disk error')
    monkeypatch.setattr(database, 'write_state', fail)
    with pytest.raises(OSError):
        import_json(source, apply=True)
    assert database.setting('partial') is None
    assert database.setting('permissions') is None


def test_bad_json_stops_import_without_writing(ctx, tmp_path):
    source = tmp_path / 'legacy'
    source.mkdir()
    (source / 'tracker_test_data.json').write_text('{invalid', encoding='utf-8')
    empty_target()
    with pytest.raises(json.JSONDecodeError):
        import_json(source, apply=True)
    assert database.get_db().execute('SELECT COUNT(*) FROM records').fetchone()[0] == 0


def test_cli_migration_is_dry_run_by_default(ctx, tmp_path):
    source = tmp_path / 'legacy'
    replica(source, 'tracker_test_data.json', make_data(items=[{'id': 'i1'}]))
    empty_target()
    result = ctx.app.test_cli_runner().invoke(args=['import-json', '--source', str(source)])
    assert result.exit_code == 0
    assert json.loads(result.output)['applied'] is False
    assert database.read_state()['items'] == []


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
