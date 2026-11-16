"""Regression coverage for authorization, replicated deletion and failed writes."""
import json
from concurrent.futures import ThreadPoolExecutor

import pytest
import app as tracker_app
from tests.conftest import ADMIN, MEMBRO, OTHER, make_config, make_data


def project(owner=OTHER, pid='p1'):
    return {'id': pid, 'owner_id': owner['id'], 'owner_email': owner['email']}


@pytest.mark.parametrize('old_role', ['admin', 'lider'])
def test_explicit_member_overrides_old_role(ctx, old_role):
    data = make_data(users=[{**MEMBRO, 'role': old_role}])
    ctx.write_data(data)
    ctx.write_config(make_config(usuarios=[{'email': MEMBRO['email'], 'papel': 'membro'}]))
    assert tracker_app._get_user_role(MEMBRO['id'], data, email=MEMBRO['email']) == 'membro'
    ctx.set_user(MEMBRO)
    assert ctx.client.post('/api/config', json={'analysts': []}).status_code == 403


def test_me_respects_demotion_even_with_old_seed_and_bootstrap(ctx, monkeypatch):
    ctx.set_user(MEMBRO)
    ctx.write_config(make_config(usuarios=[{'email': MEMBRO['email'], 'papel': 'membro'}]))
    monkeypatch.setattr(tracker_app, 'ADMIN_EMAIL', MEMBRO['email'])
    tracker_app._save_usr_seed(MEMBRO['email'], {'_meta': {'role': 'admin'}})
    assert ctx.client.get('/api/me').get_json()['role'] == 'membro'


@pytest.mark.parametrize('bucket', ['flowcharts', 'uml', 'versions', 'mapa', 'mapas'])
@pytest.mark.parametrize('method', ['put', 'delete'])
def test_project_resource_requires_access(ctx, bucket, method):
    ctx.set_user(MEMBRO)
    ctx.write_data(make_data(projects=[project()], **{
        bucket: [{'id': 'r1', 'project_id': 'p1'}]}))
    response = getattr(ctx.client, method)('/api/' + bucket + '/r1', json={})
    assert response.status_code == 403
    ctx.write_config(make_config(project_permissions={
        'p1': {'owners': [], 'allowed': [MEMBRO['email']]}}))
    response = getattr(ctx.client, method)('/api/' + bucket + '/r1', json={'title': 'Updated'})
    assert response.status_code == 200


@pytest.mark.parametrize('bucket', ['flowcharts', 'uml', 'versions', 'mapa', 'mapas', 'items'])
def test_create_requires_project_access_and_stamps_owner(ctx, bucket):
    ctx.set_user(MEMBRO)
    ctx.write_data(make_data(projects=[project()]))
    payload = {'project_id': 'p1', 'owner_id': OTHER['id']}
    assert ctx.client.post('/api/' + bucket, json=payload).status_code == 403
    ctx.write_config(make_config(project_permissions={
        'p1': {'owners': [], 'allowed': [MEMBRO['email']]}}))
    response = ctx.client.post('/api/' + bucket, json=payload)
    assert response.status_code == 201
    assert response.get_json()['owner_id'] == MEMBRO['id']


def test_cannot_move_owned_item_into_foreign_project(ctx):
    ctx.set_user(MEMBRO)
    ctx.write_data(make_data(projects=[project(MEMBRO), project(OTHER, 'p2')],
        items=[{'id': 'i1', 'owner_id': MEMBRO['id'], 'project_id': 'p1'}]))
    assert ctx.client.put('/api/items/i1', json={'project_id': 'p2'}).status_code == 403
    assert ctx.client.put('/api/items/i1', json={'owner_id': OTHER['id']}).status_code == 400


def test_unowned_legacy_project_is_not_editable_by_any_member(ctx):
    ctx.set_user(MEMBRO)
    ctx.write_data(make_data(projects=[{'id': 'p1'}]))
    assert ctx.client.put('/api/projects/p1', json={'name': 'X'}).status_code == 403
    assert ctx.client.delete('/api/projects/p1').status_code == 403


def test_deleted_item_stays_deleted_when_newer_offline_replica_returns(ctx):
    ctx.set_user(MEMBRO)
    original = make_data(items=[{'id': 'i1', 'owner_id': MEMBRO['id']}])
    ctx.write_data(original, 'tracker_other_data.json')
    assert ctx.client.delete('/api/items/i1').status_code == 200
    saved = json.loads((ctx.kit / 'tracker_membro_data.json').read_text(encoding='utf-8'))
    assert saved['_deleted']['items'] == ['i1']
    ctx.write_data(make_data(items=original['items'], ts_offset=60), 'tracker_other_data.json')
    assert ctx.client.get('/api/items').get_json() == []


def test_deleted_project_removes_late_children_and_legacy_root_data(ctx):
    ctx.set_user(MEMBRO)
    ctx.write_data(make_data(projects=[project(MEMBRO)]), 'tracker_membro_data.json')
    assert ctx.client.delete('/api/projects/p1').status_code == 200
    replica = make_data(projects=[project(MEMBRO)], ts_offset=60,
        uml=[{'id': 'late', 'project_id': 'p1'}], items=[{'id': 'i1', 'project_id': 'p1'}])
    (ctx.base / 'tracker_old_data.json').write_text(json.dumps(replica), encoding='utf-8')
    ctx.reset()
    assert ctx.client.get('/api/projects').get_json() == []
    assert ctx.client.get('/api/uml').get_json() == []
    assert ctx.client.get('/api/items').get_json() == []


def test_failed_replace_returns_error_and_preserves_disk_and_cache(ctx, monkeypatch):
    ctx.set_user(MEMBRO)
    original = make_data(items=[{'id': 'i1', 'owner_id': MEMBRO['id'], 'title': 'Original'}])
    ctx.write_data(original, 'tracker_membro_data.json')
    target = ctx.kit / 'tracker_membro_data.json'
    before = target.read_bytes()
    tracker_app.load_data()
    def fail(*args):
        raise OSError('simulated disk failure')
    monkeypatch.setattr(tracker_app.os, 'replace', fail)
    response = ctx.client.put('/api/items/i1', json={'title': 'Unsaved'})
    assert response.status_code == 500
    assert 'traceback' not in response.get_json()
    assert target.read_bytes() == before
    assert ctx.client.get('/api/items').get_json()[0]['title'] == 'Original'
    assert list(ctx.kit.glob('.tracker-*.tmp')) == []


def test_failed_permission_save_preserves_cached_config(ctx, monkeypatch):
    ctx.write_config(make_config())
    tracker_app._load_config()
    def fail(*args):
        raise OSError('simulated disk failure')
    monkeypatch.setattr(tracker_app.os, 'replace', fail)
    with pytest.raises(OSError):
        tracker_app._add_project_perm('p1', MEMBRO['email'], 'owners')
    assert tracker_app._get_project_perms('p1')['owners'] == []


def test_routine_cycle_ownership_and_shared_process(ctx):
    ctx.set_user(MEMBRO)
    ctx.write_data(make_data())
    response = ctx.client.post('/api/rotina/ciclos', json={'nome': 'Test'})
    assert response.status_code == 201
    cid = response.get_json()['id']
    response = ctx.client.post('/api/rotina/tarefas', json={'ciclo_id': cid, 'titulo': 'T'})
    assert response.status_code == 201
    tid = response.get_json()['id']
    ctx.set_user(OTHER)
    assert ctx.client.delete('/api/rotina/ciclos/' + cid).status_code == 403
    assert ctx.client.put('/api/rotina/tarefas/' + tid, json={'titulo': 'X'}).status_code == 403
    assert ctx.client.post('/api/rotina/tarefas', json={'ciclo_id': cid}).status_code == 403
    assert ctx.client.put('/api/rotina/processo', json={}).status_code == 403
    ctx.write_config(make_config(analysts=[{'email': OTHER['email'], 'role': 'lider'}]))
    assert ctx.client.put('/api/rotina/processo', json={'nome': 'Process'}).status_code == 200


def test_parallel_routine_creation_preserves_all_tasks(ctx):
    ctx.set_user(MEMBRO)
    ctx.write_data(make_data())
    cid = ctx.client.post('/api/rotina/ciclos', json={'nome': 'Parallel'}).get_json()['id']
    def create_task(number):
        with tracker_app.app.test_client() as client:
            return client.post('/api/rotina/tarefas', json={'ciclo_id': cid, 'titulo': str(number)}).status_code
    with ThreadPoolExecutor(max_workers=6) as executor:
        assert list(executor.map(create_task, range(12))) == [201] * 12
    ctx.reset()
    tasks = ctx.client.get('/api/rotina/tarefas').get_json()
    assert len(tasks) == 12
    assert {t['titulo'] for t in tasks} == {str(n) for n in range(12)}


@pytest.mark.parametrize('endpoint', ['download-own', 'download-main'])
def test_download_preserves_deletion_markers_and_default_types(ctx, monkeypatch, endpoint):
    ctx.set_user(MEMBRO)
    ctx.write_data(make_data(_deleted={'items': ['i1']}), 'tracker_membro_data.json')
    # Simulate an old-format cloud file without the new dict fields.
    remote = {'items': [{'id': 'i1', 'title': 'Old'}]}
    monkeypatch.setattr(tracker_app, 'sp_get_json',
        lambda name: (dict(remote), None) if name == 'tracker_membro_data.json' else (None, None))
    response = ctx.client.post('/api/sp/' + endpoint,
                               json={'files': ['tracker_membro_data.json']})
    assert response.status_code == 200
    ctx.reset()
    assert ctx.client.get('/api/items').get_json() == []
    saved = json.loads((ctx.kit / 'tracker_membro_data.json').read_text(encoding='utf-8'))
    assert saved['_deleted']['items'] == ['i1']
    assert isinstance(saved['rot_processo'], dict)


def test_unreadable_permission_config_does_not_restore_old_admin_role(ctx):
    ctx.set_user(MEMBRO)
    ctx.write_data(make_data(users=[{**MEMBRO, 'role': 'admin'}]))
    (ctx.base / 'config.json').write_text('{broken', encoding='utf-8')
    response = ctx.client.post('/api/config', json={'analysts': []})
    assert response.status_code == 500


def test_reloading_disk_still_merges_deletions_from_other_files(ctx):
    ctx.set_user(MEMBRO)
    ctx.write_data(make_data(items=[{'id': 'i1'}]), 'tracker_membro_data.json')
    ctx.write_data(make_data(_deleted={'items': ['i1']}), 'tracker_other_data.json')
    with tracker_app.app.test_request_context():
        tracker_app.g.user_email = MEMBRO['email']
        assert tracker_app._reload_cache_from_disk()
        assert tracker_app.load_data()['items'] == []


def test_cloned_tasks_belong_to_creator_and_follow_cycle_deletion(ctx):
    ctx.set_user(MEMBRO)
    ctx.write_data(make_data(
        rotina_ciclos=[{'id': 'old', 'owner_id': OTHER['id']}],
        rotina_tarefas=[{'id': 'old-task', 'ciclo_id': 'old', 'owner_id': OTHER['id']}]))
    cid = ctx.client.post('/api/rotina/ciclos', json={'nome': 'New'}).get_json()['id']
    response = ctx.client.post('/api/rotina/ciclos/' + cid + '/clonar', json={'origem_ciclo_id': 'old'})
    assert response.status_code == 201
    task = response.get_json()[0]
    assert task['owner_id'] == MEMBRO['id']
    assert task['id'] != 'old-task'
    assert ctx.client.put('/api/rotina/tarefas/' + task['id'], json={'titulo': 'Mine'}).status_code == 200
    assert ctx.client.delete('/api/rotina/ciclos/' + cid).status_code == 200
    ctx.reset()
    assert ctx.client.get('/api/rotina/tarefas?ciclo_id=' + cid).get_json() == []


def test_demo_seed_has_only_generic_tasks_and_no_contacts(ctx):
    ctx.set_user(ADMIN)
    ctx.write_data(make_data())
    ctx.write_config(make_config(analysts=[{'email': ADMIN['email'], 'role': 'admin'}]))
    response = ctx.client.post('/api/seed', json={})
    assert response.status_code == 200
    assert response.get_json()['count'] == 3
    ctx.reset()
    data = tracker_app.load_data()
    assert data['contacts'] == []
    assert len(data['projects']) == 1
    assert data['projects'][0]['owner_id'] == ADMIN['id']
    assert all('solicitante_nome' not in item and 'fonte_nome' not in item for item in data['items'])


def test_legacy_encryption_requires_local_key(monkeypatch):
    monkeypatch.setattr(tracker_app, '_CONFIG_PASSPHRASE', b'')
    with pytest.raises(RuntimeError):
        tracker_app._encrypt_cfg({'analysts': []})


def test_legacy_encryption_roundtrip_with_local_key(monkeypatch):
    monkeypatch.setattr(tracker_app, '_CONFIG_PASSPHRASE', tracker_app.os.urandom(32))
    payload = {'analysts': []}
    encrypted = tracker_app._encrypt_cfg(payload)
    assert encrypted['_enc'] == 'fernet'
    assert tracker_app._decrypt_cfg(encrypted) == payload
