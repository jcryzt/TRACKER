"""Central-server regressions: access, rollback, persistence and concurrent clients."""
from concurrent.futures import ThreadPoolExecutor

import pytest
import auth
import database
import services
from tests.conftest import ADMIN, LIDER, MEMBRO, OTHER, TestContext, make_data, make_config


def project(owner=OTHER, pid='p1'):
    return {'id': pid, 'owner_id': owner['id'], 'owner_email': owner['email']}


@pytest.mark.parametrize('bucket', ['flowcharts', 'uml', 'versions', 'mapa', 'mapas'])
@pytest.mark.parametrize('method', ['put', 'delete'])
def test_project_resource_requires_access(ctx, bucket, method):
    ctx.set_user(MEMBRO)
    ctx.write_data(make_data(projects=[project()], **{bucket: [{'id': 'r1', 'project_id': 'p1'}]}))
    assert getattr(ctx.client, method)('/api/' + bucket + '/r1', json={}).status_code == 403
    ctx.write_config(make_config(project_permissions={'p1': {'owners': [], 'allowed': [MEMBRO['email']]}}))
    assert getattr(ctx.client, method)('/api/' + bucket + '/r1', json={'title': 'Updated'}).status_code == 200


@pytest.mark.parametrize('bucket', ['flowcharts', 'uml', 'versions', 'mapa', 'mapas', 'items'])
def test_create_checks_project_and_stamps_owner(ctx, bucket):
    ctx.set_user(MEMBRO)
    ctx.write_data(make_data(projects=[project()]))
    body = {'project_id': 'p1', 'owner_id': OTHER['id']}
    assert ctx.client.post('/api/' + bucket, json=body).status_code == 403
    ctx.write_config(make_config(project_permissions={'p1': {'owners': [], 'allowed': [MEMBRO['email']]}}))
    response = ctx.client.post('/api/' + bucket, json=body)
    assert response.status_code == 201
    assert response.get_json()['owner_id'] == MEMBRO['id']


def test_data_cannot_elevate_user_or_override_explicit_member(ctx):
    ctx.set_user(MEMBRO)
    ctx.write_config(make_config(usuarios=[{'email': MEMBRO['email'], 'papel': 'membro'}]))
    ctx.write_data(make_data(users=[{**MEMBRO, 'role': 'admin'}, {**OTHER, 'role': 'admin'}]))
    assert ctx.client.get('/api/me').get_json()['role'] == 'membro'
    assert services._get_user_role(OTHER['id'], email=OTHER['email']) == 'membro'
    assert ctx.client.post('/api/config', json={'usuarios': []}).status_code == 403


def test_cannot_move_owned_item_or_change_its_identity(ctx):
    ctx.set_user(MEMBRO)
    ctx.write_data(make_data(projects=[project(MEMBRO), project(OTHER, 'p2')],
        items=[{'id': 'i1', 'owner_id': MEMBRO['id'], 'project_id': 'p1'}]))
    assert ctx.client.put('/api/items/i1', json={'project_id': 'p2'}).status_code == 403
    assert ctx.client.put('/api/items/i1', json={'owner_id': OTHER['id']}).status_code == 400


def test_project_deletion_removes_all_children_after_restart(ctx):
    ctx.set_user(MEMBRO)
    ctx.write_data(make_data(projects=[project(MEMBRO)], items=[{'id': 'i1', 'project_id': 'p1'}],
                             uml=[{'id': 'u1', 'project_id': 'p1'}]))
    assert ctx.client.delete('/api/projects/p1').status_code == 200
    # A second application instance reads the same committed database, with no merge/cache.
    from app import create_app
    other_app = create_app(dict(ctx.app.config))
    with other_app.app_context():
        state = database.read_state()
        assert state['projects'] == [] and state['items'] == [] and state['uml'] == []


def test_failed_save_rolls_back_data_and_config(ctx, monkeypatch):
    ctx.set_user(MEMBRO)
    ctx.write_data(make_data())
    real_write = database.write_state
    def fail(data):
        real_write(data)
        database.set_setting('partial', True)
        raise OSError('simulated disk failure')
    monkeypatch.setattr(database, 'write_state', fail)
    response = ctx.client.post('/api/projects', json={'name': 'Unsaved'})
    assert response.status_code == 500 and 'traceback' not in response.get_json()
    assert database.read_state()['projects'] == []
    assert database.setting('partial') is None


def test_csrf_and_two_browser_sessions_are_isolated(ctx):
    first = ctx.client
    ctx.set_user(MEMBRO)
    assert first.get('/api/me').get_json()['email'] == MEMBRO['email']
    other = TestContext(ctx.app, ctx.base / 'second')
    other.set_user(OTHER)
    assert other.client.get('/api/me').get_json()['email'] == OTHER['email']
    assert first.post('/api/projects', json={'name': 'Unsafe'}, environ_overrides={'HTTP_X_CSRF_TOKEN': ''}).status_code == 403
    assert first.post('/api/auth/logout').status_code == 200
    assert first.get('/api/projects').status_code == 401
    assert other.client.get('/api/me').get_json()['email'] == OTHER['email']


def test_routine_ownership_and_shared_process(ctx):
    ctx.set_user(MEMBRO)
    cid = ctx.client.post('/api/rotina/ciclos', json={'nome': 'Cycle'}).get_json()['id']
    task = ctx.client.post('/api/rotina/tarefas', json={'ciclo_id': cid, 'titulo': 'T'}).get_json()
    ctx.set_user(OTHER)
    assert ctx.client.delete('/api/rotina/ciclos/' + cid).status_code == 403
    assert ctx.client.put('/api/rotina/tarefas/' + task['id'], json={'titulo': 'X'}).status_code == 403
    assert ctx.client.put('/api/rotina/processo', json={}).status_code == 403
    ctx.set_user(LIDER)
    assert ctx.client.put('/api/rotina/processo', json={'nome': 'Process'}).status_code == 200


def test_concurrent_writes_across_two_app_instances_keep_all_tasks(ctx):
    from app import create_app
    ctx.set_user(MEMBRO)
    cid = ctx.client.post('/api/rotina/ciclos', json={'nome': 'Parallel'}).get_json()['id']
    cookie = ctx.client.get_cookie('session').value
    csrf = ctx.client.environ_base['HTTP_X_CSRF_TOKEN']
    apps = [ctx.app, create_app(dict(ctx.app.config))]
    def create_task(number):
        with apps[number % 2].test_client() as client:
            client.set_cookie('session', cookie)
            return client.post('/api/rotina/tarefas', json={'ciclo_id': cid, 'titulo': str(number)},
                                headers={'X-CSRF-Token': csrf}).status_code
    with ThreadPoolExecutor(max_workers=6) as executor:
        assert list(executor.map(create_task, range(16))) == [201] * 16
    tasks = ctx.client.get('/api/rotina/tarefas').get_json()
    assert {t['titulo'] for t in tasks} == {str(n) for n in range(16)}


def test_snapshot_restore_and_automatic_backup(ctx):
    ctx.write_data(make_data(projects=[project(ADMIN)], items=[{'id': 'i1', 'project_id': 'p1'}]))
    assert ctx.client.post('/api/seeds', json={'name': 'TEST'}).status_code == 200
    assert ctx.client.delete('/api/items/i1').status_code == 200
    assert ctx.client.post('/api/seeds/TEST/restaurar', json={}).status_code == 200
    assert ctx.client.get('/api/items').get_json()[0]['id'] == 'i1'
    assert any(s['name'].startswith('PRE_RESTORE_') for s in ctx.client.get('/api/seeds').get_json())


def test_last_admin_cannot_be_removed_and_roles_change_immediately(ctx):
    ctx.write_data(make_data(users=[ADMIN, MEMBRO]))
    assert ctx.client.put('/api/users/' + MEMBRO['id'] + '/role', json={'role': 'lider'}).status_code == 200
    ctx.set_user(MEMBRO)
    assert ctx.client.get('/api/me').get_json()['role'] == 'lider'
    ctx.set_user(ADMIN)
    assert ctx.client.put('/api/users/' + ADMIN['id'] + '/role', json={'role': 'membro'}).status_code == 400


@pytest.mark.parametrize('path', ['/api/shutdown', '/api/sp/push-main', '/api/sp/download-main'])
def test_legacy_operations_cannot_replace_central_data_or_stop_server(ctx, path):
    assert ctx.client.post(path, json={}).status_code == 404


def test_old_ppt_exports_are_purged(tmp_path):
    import os, time
    from routes import _purge_old_exports
    old, new = tmp_path / 'apresentacao_old.pptx', tmp_path / 'apresentacao_new.pptx'
    old.write_bytes(b'x'); new.write_bytes(b'x')
    past = time.time() - 8 * 86400
    os.utime(old, (past, past))
    _purge_old_exports(tmp_path)
    assert not old.exists() and new.exists()
