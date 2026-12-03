"""HTTP business endpoints; authentication and persistence live in separate modules."""
import json
import uuid
from flask import Blueprint, abort, current_app, g, jsonify, request, render_template, send_file, redirect
import database
import services
from services import (now, load_data, save_data, _get_token, _get_current_user, _get_user_role,
    _get_role_from_config, _get_project_perms, _can_edit_project, _add_project_perm,
    _remove_project_perm, _can_change_resource, _delete_records, _admin_required,
    _lider_or_admin_required, _load_config, _save_config)

bp = Blueprint('tracker', __name__)
_ROLES = services.ROLES


@bp.get('/')
def index():
    import auth
    if not auth.current_user():
        return redirect('/auth')
    return render_template('index.html', csrf_token=auth.csrf_token())


@bp.get('/health')
def health():
    database.get_db().execute('SELECT 1')
    return jsonify(ok=True)


@bp.get('/api/me')
def me():
    with database.transaction(database.get_db()):
        return jsonify(services.register_user(g.user))


@bp.get('/api/users')
def users():
    data = load_data()
    return jsonify([{**u, 'role': _get_user_role(u['id'], data, u.get('email'))} for u in data['users']])


@bp.put('/api/users/<uid>/role')
def user_role(uid):
    data, _ = _admin_required()
    user = next((u for u in data['users'] if u['id'] == uid), None)
    if user is None:
        abort(404, 'Usuário não encontrado')
    role = request.get_json().get('role')
    if role not in _ROLES:
        abort(400, 'Papel inválido')
    cfg = _load_config()
    entry = next((u for u in cfg['usuarios'] if user['email'].lower() in services._config_user_emails(u)), None)
    if entry is None:
        entry = {'email': user['email'].lower(), 'projetos_dono': [], 'projetos_acesso': []}
        cfg['usuarios'].append(entry)
    entry['papel'] = role
    _require_admin_remaining(cfg)
    _save_config(cfg)
    return jsonify({**user, 'role': role})


def _require_admin_remaining(cfg):
    if not any(u.get('papel') == 'admin' for u in cfg['usuarios']):
        abort(400, 'Mantenha ao menos um administrador')


def _analyst(user):
    return {**user, 'name': user.get('name', ''), 'role': user.get('papel', 'membro')}


@bp.get('/api/config')
def config_get():
    cfg = _load_config()
    return jsonify({**cfg, 'analysts': [_analyst(u) for u in cfg['usuarios']]})


@bp.post('/api/config')
def config_set():
    _admin_required()
    body = request.get_json()
    if not isinstance(body.get('usuarios'), list):
        abort(400, 'Informe usuarios no formato centralizado')
    cfg = {'usuarios': body['usuarios']}
    _require_admin_remaining(cfg)
    _save_config(cfg)
    return jsonify(ok=True)


@bp.route('/api/config/analyst', methods=['POST'])
@bp.route('/api/config/analyst/<path:email>', methods=['PUT', 'DELETE'])
def config_analyst(email=None):
    _admin_required()
    body = request.get_json(silent=True) or {}
    email = (email or body.get('email') or '').strip().lower()
    if not email or '@' not in email:
        abort(400, 'Email obrigatório')
    cfg = _load_config()
    entry = next((u for u in cfg['usuarios'] if email in services._config_user_emails(u)), None)
    if request.method == 'POST':
        if entry:
            abort(409, 'Usuário já cadastrado')
        entry = {'email': email, 'papel': 'membro', 'projetos_dono': [], 'projetos_acesso': []}
        cfg['usuarios'].append(entry)
    elif entry is None:
        abort(404, 'Usuário não encontrado')
    if request.method == 'DELETE':
        cfg['usuarios'].remove(entry)
        # Revocation applies immediately to all this user's active browser sessions.
        for row in database.get_db().execute('SELECT id,payload FROM sessions').fetchall():
            if json.loads(row['payload']).get('user', {}).get('email') in services._config_user_emails(entry):
                database.get_db().execute('DELETE FROM sessions WHERE id=?', (row['id'],))
    else:
        for key in ('name', 'initials', 'color', 'emails', 'projetos_dono', 'projetos_acesso'):
            if key in body:
                entry[key] = body[key]
        entry['papel'] = body.get('role', body.get('papel', entry['papel']))
    _require_admin_remaining(cfg)
    _save_config(cfg)
    return jsonify(ok=True, analyst=_analyst(entry))


@bp.get('/api/sp/status')
def central_status():
    return jsonify(mode='central', centralized=True, onedrive_available=False,
                   graph_authenticated=False, authenticated=True)


def _snapshot_name(name):
    import re
    name = (name or '').strip().upper().removesuffix('.JSON')
    if not re.fullmatch(r'[A-Z0-9_ .-]{1,100}', name):
        abort(400, 'Nome do snapshot inválido')
    return name


def _save_snapshot(name, state, specialist=''):
    name = _snapshot_name(name)
    snapshot = {**state, '_meta': {'name': name, 'especialista': specialist,
                                  'created_at': services.utcnow()}}
    try:
        database.get_db().execute('INSERT INTO snapshots VALUES (?, ?, ?)',
                                  (name, json.dumps(snapshot, ensure_ascii=False), services.utcnow()))
    except __import__('sqlite3').IntegrityError:
        abort(409, 'Já existe um snapshot com esse nome')
    return name


@bp.get('/api/seeds')
def snapshots():
    result = []
    for row in database.get_db().execute('SELECT name,payload,created FROM snapshots ORDER BY created DESC'):
        snapshot = json.loads(row['payload'])
        result.append({'name': row['name'], 'filename': row['name'] + '.json', 'source': 'central',
            'created_at': row['created'], 'especialista': snapshot.get('_meta', {}).get('especialista', ''),
            'n_projects': len(snapshot['projects']), 'n_total': len(snapshot['items']),
            'n_finalizados': sum(i.get('status') == 'concluido' for i in snapshot['items']),
            'n_pendentes': sum(i.get('status') in ('backlog', 'andamento', 'revisao') for i in snapshot['items'])})
    return jsonify(result)


@bp.get('/api/seeds/<name>')
def snapshot_get(name):
    row = database.get_db().execute('SELECT payload FROM snapshots WHERE name=?', (_snapshot_name(name),)).fetchone()
    if not row:
        abort(404, 'Snapshot não encontrado')
    return jsonify(json.loads(row['payload']))


@bp.post('/api/seeds')
@bp.post('/api/seeds/fechar')
def snapshot_create():
    data, _ = _lider_or_admin_required()
    body = request.get_json()
    name = _save_snapshot(body.get('name'), data, body.get('especialista', ''))
    if request.path.endswith('/fechar'):
        data['items'] = [i for i in data['items'] if body.get('levar_inacabados', True)
                         and i.get('status') in ('backlog', 'andamento', 'revisao')]
        save_data(data)
    return jsonify(ok=True, name=name, filename=name + '.json', via='central',
                   count=len(data['items']), n_levados=len(data['items']))


@bp.post('/api/seeds/<name>/restaurar')
def snapshot_restore(name):
    data, _ = _lider_or_admin_required()
    row = database.get_db().execute('SELECT payload FROM snapshots WHERE name=?', (_snapshot_name(name),)).fetchone()
    if not row:
        abort(404, 'Snapshot não encontrado')
    backup = _save_snapshot('PRE_RESTORE_' + uuid.uuid4().hex.upper(), data)
    restored = json.loads(row['payload'])
    restored['users'] = data['users']
    if (request.get_json(silent=True) or {}).get('levar_inacabados'):
        ids = {i['id'] for i in restored['items']}
        restored['items'].extend(i for i in data['items'] if i['id'] not in ids
                                 and i.get('status') in ('backlog', 'andamento', 'revisao'))
    save_data(restored)
    return jsonify(ok=True, backup=backup + '.json', restored=True)


EXPORT_MAX_AGE_DAYS = 7


def _purge_old_exports(folder, max_age_days=EXPORT_MAX_AGE_DAYS):
    """Apaga apresentações geradas há mais de max_age_days dias."""
    import time
    limit = time.time() - max_age_days * 86400
    for old in folder.glob('apresentacao_*.pptx'):
        try:
            if old.stat().st_mtime < limit:
                old.unlink()
        except OSError:
            pass


@bp.get('/api/export/ppt/diag')
def export_diag():
    import shutil
    return jsonify(node_found=bool(shutil.which('node')), mode='central')


@bp.post('/api/export/ppt')
def export_ppt():
    import shutil
    import subprocess
    from pathlib import Path
    node = shutil.which('node')
    if not node:
        abort(503, 'Instale Node.js no servidor e execute npm ci na pasta do Tracker')
    body = request.get_json()
    data = load_data()
    cfg = {**body, 'items': data['items'], 'projects': data['projects'], 'mapa_cards': data['mapa'],
           'calendario': data['calendario'], 'rotina_tarefas': data['rotina_tarefas']}
    folder = __import__('pathlib').Path(current_app.config['DATA_DIR']) / 'exports'
    folder.mkdir(parents=True, exist_ok=True)
    _purge_old_exports(folder)
    filename = 'apresentacao_' + uuid.uuid4().hex + '.pptx'
    config_file = folder / (uuid.uuid4().hex + '.json')
    output = folder / filename
    config_file.write_text(json.dumps(cfg, ensure_ascii=False), encoding='utf-8')
    try:
        result = subprocess.run([node, str(Path(current_app.config['SOURCE_DIR']) / 'gerar_ppt.js'),
                                 str(config_file), str(output)], cwd=current_app.config['SOURCE_DIR'],
                                 capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=90)
        if result.returncode or not output.is_file():
            current_app.logger.error('PPT generation failed: %s', result.stderr[:1000])
            abort(500, 'Não foi possível gerar a apresentação')
        with database.transaction(database.get_db()):
            database.set_setting('export:' + filename, g.user['id'])
        return jsonify(ok=True, filename=filename, url='/api/export/ppt/download/' + filename)
    except subprocess.TimeoutExpired:
        abort(504, 'O tempo limite para gerar a apresentação foi excedido')
    finally:
        config_file.unlink(missing_ok=True)


@bp.get('/api/export/ppt/download/<filename>')
def export_download(filename):
    from pathlib import Path
    owner = database.setting('export:' + filename)
    if owner is None or (owner != g.user['id'] and g.user['role'] not in ('admin', 'lider')):
        abort(404, 'Arquivo não encontrado')
    path = Path(current_app.config['DATA_DIR']) / 'exports' / filename
    if not path.is_file():
        abort(404, 'Arquivo não encontrado')
    return send_file(path, as_attachment=True, download_name=filename)



_RESOURCE_ROUTES = {
    'flowcharts': ('flowcharts', 'fid'), 'uml': ('uml', 'did'),
    'versions': ('versions', 'vid'), 'mapa': ('mapa', 'mid'),
    'mapas': ('mapas', 'mid'), 'rotina/ciclos': ('rotina_ciclos', 'cid'),
    'rotina/tarefas': ('rotina_tarefas', 'tid'),
    'items': ('items', 'iid'), 'projects': ('projects', 'pid'),
}


@bp.before_request
def protect_resource_writes():
    if request.method not in ('POST', 'PUT', 'PATCH', 'DELETE'):
        return
    route = next((key for key in _RESOURCE_ROUTES
                  if request.path == '/api/' + key or request.path.startswith('/api/' + key + '/')), None)
    if route is None and request.path != '/api/rotina/processo':
        return
    token, _ = _get_token()
    user = _get_current_user(token) if token else None
    if not user:
        return jsonify({'error': 'Não autenticado'}), 401
    data = load_data()
    privileged = _get_user_role(user['id'], data, email=user.get('email')) in ('admin', 'lider')
    if request.path == '/api/rotina/processo':
        if not privileged:
            return jsonify({'error': 'Apenas líderes e admins podem editar o processo compartilhado'}), 403
        return
    payload = request.get_json(silent=True)
    if request.method in ('POST', 'PUT', 'PATCH') and not isinstance(payload, dict):
        return jsonify({'error': 'Corpo JSON inválido'}), 400
    payload = payload if isinstance(payload, dict) else {}
    bucket, param = _RESOURCE_ROUTES[route]
    oid = (request.view_args or {}).get(param)
    resource = next((obj for obj in data.get(bucket, []) if obj['id'] == oid), None) if oid else None
    if oid and resource is None:
        return jsonify({'error': 'not found'}), 404
    if resource is not None:
        access_resource = resource
        if bucket == 'rotina_tarefas' and not resource.get('owner_id'):
            access_resource = next((c for c in data.get('rotina_ciclos', [])
                                    if c['id'] == resource.get('ciclo_id')), resource)
        if bucket == 'projects':
            allowed = privileged or _can_edit_project(user.get('email', ''), oid, data, owners_only=True)
            allowed = allowed or resource.get('owner_id') == user['id']
        else:
            allowed = _can_change_resource(user, access_resource, data)
        if not allowed:
            return jsonify({'error': 'Sem permissão para alterar este registro'}), 403
        for key in ('id', 'owner_id', 'owner_email'):
            if key in payload and payload[key] != resource.get(key):
                return jsonify({'error': 'Identidade e proprietário não podem ser alterados'}), 400
            if key in resource:
                payload[key] = resource[key]
    destination = {**(resource or {}), **payload}
    creating = request.method == 'POST' and not oid
    if bucket == 'rotina_tarefas' and (creating or 'ciclo_id' in payload):
        cycle = next((c for c in data.get('rotina_ciclos', [])
                      if c['id'] == destination.get('ciclo_id')), None)
        if not cycle:
            return jsonify({'error': 'Ciclo inexistente'}), 404
        if not _can_change_resource(user, cycle, data):
            return jsonify({'error': 'Sem permissão no ciclo de destino'}), 403
    if bucket != 'projects' and (creating or ('project_id' in payload and
            payload['project_id'] != (resource or {}).get('project_id')) or request.endpoint == 'import_orphans'):
        pid = destination.get('project_id')
        if pid:
            if not any(p['id'] == pid for p in data['projects']):
                return jsonify({'error': 'Projeto inexistente'}), 404
            if not _can_change_resource(user, {'project_id': pid}, data):
                return jsonify({'error': 'Sem permissão no projeto de destino'}), 403
        elif bucket == 'items' or (resource and resource.get('project_id')):
            return jsonify({'error': 'Projeto obrigatório'}), 400
    if creating:
        # Flask caches parsed JSON; handlers receive trusted owner fields.
        payload['owner_id'] = user['id']
        payload['owner_email'] = user.get('email', '').lower()


@bp.route('/api/contacts', methods=['GET'])
def get_contacts():
    return jsonify(load_data().get('contacts', []))


@bp.route('/api/contacts', methods=['POST'])
def add_contact():
    token, _ = _get_token()
    if not token: return jsonify({'error': 'Não autenticado'}), 401
    data = load_data()
    c = (request.get_json(silent=True) or {}) or {}
    if not c.get('nome'): return jsonify({'error': 'Nome obrigatório'}), 400
    c['id']         = str(uuid.uuid4())
    c['created_at'] = now()
    data.setdefault('contacts', []).append(c)
    save_data(data)
    return jsonify(c), 201


@bp.route('/api/contacts/<cid>', methods=['PUT'])
def update_contact(cid):
    token, _ = _get_token()
    if not token: return jsonify({'error': 'Não autenticado'}), 401
    data = load_data()
    for i, c in enumerate(data.get('contacts', [])):
        if c['id'] == cid:
            data['contacts'][i].update((request.get_json(silent=True) or {}) or {})
            save_data(data)
            return jsonify(data['contacts'][i])
    return jsonify({'error': 'not found'}), 404


@bp.route('/api/contacts/<cid>', methods=['DELETE'])
def delete_contact(cid):
    data, err = _admin_required()
    if err: return err
    _delete_records(data, 'contacts', lambda c: c['id'] == cid)
    save_data(data)
    return jsonify({'ok': True})


@bp.route('/api/calendario', methods=['GET'])
def get_calendario():
    return jsonify(load_data().get('calendario', []))


@bp.route('/api/calendario', methods=['POST'])
def add_cal():
    token, _ = _get_token()
    user = _get_current_user(token) if token else None
    if not user: return jsonify({'error': 'Não autenticado'}), 401
    data = load_data()
    c = (request.get_json(silent=True) or {}) or {}
    if not c.get('nome'): return jsonify({'error': 'Nome obrigatório'}), 400
    c['id'] = str(uuid.uuid4())
    data.setdefault('calendario', []).append(c)
    save_data(data); return jsonify(c), 201


@bp.route('/api/calendario/<cid>', methods=['PUT'])
def update_cal(cid):
    token, _ = _get_token()
    user = _get_current_user(token) if token else None
    if not user: return jsonify({'error': 'Não autenticado'}), 401
    data = load_data()
    for i, c in enumerate(data.get('calendario', [])):
        if c['id'] == cid:
            data['calendario'][i].update((request.get_json(silent=True) or {}) or {})
            save_data(data)
            return jsonify(data['calendario'][i])
    return jsonify({'error': 'Not found'}), 404


@bp.route('/api/calendario/<cid>', methods=['DELETE'])
def delete_cal(cid):
    token, _ = _get_token()
    user = _get_current_user(token) if token else None
    if not user: return jsonify({'error': 'Não autenticado'}), 401
    data = load_data()
    _delete_records(data, 'calendario', lambda c: c['id'] == cid)
    save_data(data)
    return jsonify({'ok': True})


@bp.route('/api/projects', methods=['GET'])
def get_projects(): return jsonify(load_data()['projects'])


@bp.route('/api/projects', methods=['POST'])
def add_project():
    token, _ = _get_token()
    user = _get_current_user(token) if token else None
    if not user: return jsonify({'error': 'Não autenticado'}), 401
    data = load_data()
    p = (request.get_json(silent=True) or {}) or {}; p['id'] = str(uuid.uuid4()); p['created_at'] = now()
    p['owner_id']   = user['id']
    p['owner_name'] = user.get('name', '')
    p['owner_email'] = (user.get('email') or '').lower()
    data['projects'].append(p); save_data(data)
    # Auto-registra criador como owner no project_permissions do config
    owner_email = (user.get('email') or '').lower()
    if owner_email and p.get('id'):
        _add_project_perm(p['id'], owner_email, 'owners')
    return jsonify(p), 201


@bp.route('/api/projects/<pid>', methods=['PUT'])
def update_project(pid):
    token, _ = _get_token()
    user = _get_current_user(token) if token else None
    if not user: return jsonify({'error': 'Não autenticado'}), 401
    data = load_data()
    role = _get_user_role(user['id'], data, email=(user.get('email') or user.get('mail') or ''))
    is_privileged = role in ('admin', 'lider')
    for i, p in enumerate(data['projects']):
        if p['id'] == pid:
            if p.get('owner_id') != user['id'] and not is_privileged:
                # Verifica se é owner via project_permissions
                ue = (user.get('email') or '').lower()
                if not _can_edit_project(ue, pid, data, owners_only=True):
                    return jsonify({'error': 'Somente o dono ou lider/admin pode editar este projeto'}), 403
            data['projects'][i].update((request.get_json(silent=True) or {})); save_data(data); return jsonify(data['projects'][i])
    return jsonify({'error': 'not found'}), 404


@bp.route('/api/projects/<pid>', methods=['DELETE'])
def delete_project(pid):
    token, _ = _get_token()
    user = _get_current_user(token) if token else None
    if not user: return jsonify({'error': 'Não autenticado'}), 401
    data = load_data()
    role = _get_user_role(user['id'], data, email=(user.get('email') or user.get('mail') or ''))
    is_privileged = role in ('admin', 'lider')
    proj = next((p for p in data['projects'] if p['id'] == pid), None)
    if not proj: return jsonify({'error': 'not found'}), 404
    if proj.get('owner_id') != user['id'] and not is_privileged:
        ue = (user.get('email') or '').lower()
        if not _can_edit_project(ue, pid, data, owners_only=True):
            return jsonify({'error': 'Somente o dono ou lider/admin pode excluir este projeto'}), 403
    _delete_records(data, 'projects', lambda p: p['id'] == pid)
    _delete_records(data, 'items', lambda i: i.get('project_id') == pid)
    _delete_records(data, 'flowcharts', lambda f: f.get('project_id') == pid)
    _delete_records(data, 'versions', lambda v: v.get('project_id') == pid)
    _delete_records(data, 'mapa', lambda m: m.get('project_id') == pid)
    _delete_records(data, 'mapas', lambda m: m.get('project_id') == pid)
    for bucket in ('uml', 'rotina_ciclos', 'rotina_tarefas', 'recebimentos'):
        _delete_records(data, bucket, lambda obj: obj.get('project_id') == pid)
    save_data(data)

    return jsonify({'ok': True})


@bp.route('/api/project-permissions', methods=['GET'])
def get_all_project_permissions():
    """Retorna dict de project_permissions derivado do config.json."""
    token, _ = _get_token()
    if not token: return jsonify({'error': 'Não autenticado'}), 401
    cfg = _load_config()
    pp: dict = {}
    for u in cfg.get('usuarios', []):
        email = (u.get('email') or '').lower()
        for pid in u.get('projetos_dono', []):
            pp.setdefault(pid, {'owners': [], 'allowed': []})['owners'].append(email)
        for pid in u.get('projetos_acesso', []):
            pp.setdefault(pid, {'owners': [], 'allowed': []})['allowed'].append(email)
    return jsonify(pp)


@bp.route('/api/project-permissions/<pid>/add', methods=['POST'])
def add_project_permission(pid):
    """Adiciona email como owner ou allowed de um projeto."""
    token, _ = _get_token()
    user = _get_current_user(token) if token else None
    if not user: return jsonify({'error': 'Não autenticado'}), 401
    data = load_data()
    role = _get_user_role(user['id'], data, email=(user.get('email') or ''))
    is_privileged = role in ('admin', 'lider')
    ue = (user.get('email') or '').lower()
    if not is_privileged and not _can_edit_project(ue, pid, data, owners_only=True):
        return jsonify({'error': 'Somente admins e donos do projeto podem gerenciar acessos'}), 403
    body = (request.get_json(silent=True) or {}) or {}
    email = (body.get('email') or '').strip().lower()
    perm_type = body.get('type', 'allowed')  # 'owners' ou 'allowed'
    if not email: return jsonify({'error': 'Email obrigatório'}), 400
    if perm_type not in ('owners', 'allowed'): return jsonify({'error': 'Tipo inválido'}), 400
    _add_project_perm(pid, email, perm_type)
    return jsonify({'ok': True, 'perms': _get_project_perms(pid)})


@bp.route('/api/project-permissions/<pid>/remove', methods=['POST'])
def remove_project_permission(pid):
    """Remove email de owners e allowed de um projeto."""
    token, _ = _get_token()
    user = _get_current_user(token) if token else None
    if not user: return jsonify({'error': 'Não autenticado'}), 401
    data = load_data()
    role = _get_user_role(user['id'], data, email=(user.get('email') or ''))
    is_privileged = role in ('admin', 'lider')
    ue = (user.get('email') or '').lower()
    if not is_privileged and not _can_edit_project(ue, pid, data, owners_only=True):
        return jsonify({'error': 'Somente admins e donos do projeto podem gerenciar acessos'}), 403
    body = (request.get_json(silent=True) or {}) or {}
    email = (body.get('email') or '').strip().lower()
    if not email: return jsonify({'error': 'Email obrigatório'}), 400
    _remove_project_perm(pid, email)
    return jsonify({'ok': True, 'perms': _get_project_perms(pid)})


@bp.route('/api/items', methods=['GET'])
def get_items():
    data = load_data(); pid = request.args.get('project')
    return jsonify([i for i in data['items'] if i.get('project_id') == pid] if pid else data['items'])


@bp.route('/api/items', methods=['POST'])
def add_item():
    token, _ = _get_token()
    user  = _get_current_user(token) if token else None
    data  = load_data()
    item  = (request.get_json(silent=True) or {})
    item['id']         = str(uuid.uuid4())
    item['created_at'] = now()
    # Registra proprietário do item
    if user:
        item['owner_id']   = user['id']
        item['owner_name'] = user.get('name', '')
    if item.get('assignee_id') and not item.get('assignee_name'):
        u = next((u for u in data['users'] if u['id'] == item['assignee_id']), None)
        if u: item['assignee_name'] = u.get('name','')
    data['items'].append(item); save_data(data); return jsonify(item), 201


@bp.route('/api/items/<iid>', methods=['PUT'])
def update_item(iid):
    token, _ = _get_token()
    user  = _get_current_user(token) if token else None
    if not user: return jsonify({'error': 'Não autenticado'}), 401
    data  = load_data()
    role  = _get_user_role(user['id'], data, email=(user.get('email') or user.get('mail') or ''))
    is_privileged = role in ('admin', 'lider')  # admin e lider editam qualquer item
    payload = (request.get_json(silent=True) or {})
    if payload.get('assignee_id') and not payload.get('assignee_name'):
        u = next((u for u in data['users'] if u['id'] == payload['assignee_id']), None)
        if u: payload['assignee_name'] = u.get('name','')
    user_email_lc = (user.get('email') or '').lower()
    for i, item in enumerate(data['items']):
        if item['id'] == iid:
            # Só dono, lider/admin, ou autorizado no projeto pode editar
            is_own = item.get('owner_id') == user['id']
            if not is_own and not is_privileged:
                proj_id = item.get('project_id', '')
                if not (proj_id and _can_edit_project(user_email_lc, proj_id, data)):
                    return jsonify({'error': 'Você não tem permissão para editar este item'}), 403
            data['items'][i].update(payload); save_data(data); return jsonify(data['items'][i])
    return jsonify({'error': 'not found'}), 404


@bp.route('/api/items/<iid>', methods=['DELETE'])
def delete_item(iid):
    token, _ = _get_token()
    user  = _get_current_user(token) if token else None
    if not user: return jsonify({'error': 'Não autenticado'}), 401
    data  = load_data()
    is_privileged = _get_user_role(user['id'], data, email=(user.get('email') or user.get('mail') or '')) in ('admin', 'lider')
    item  = next((i for i in data['items'] if i['id'] == iid), None)
    if not item: return jsonify({'error': 'not found'}), 404
    is_own = item.get('owner_id') == user['id']
    if not is_own and not is_privileged:
        proj_id = item.get('project_id', '')
        user_email_lc = (user.get('email') or '').lower()
        if not (proj_id and _can_edit_project(user_email_lc, proj_id, data)):
            return jsonify({'error': 'Você não tem permissão para apagar este item'}), 403
    _delete_records(data, 'items', lambda i: i['id'] == iid)
    save_data(data); return jsonify({'ok': True})


@bp.route('/api/flowcharts', methods=['GET'])
def get_flowcharts():
    data = load_data(); pid = request.args.get('project')
    return jsonify([f for f in data['flowcharts'] if f.get('project_id') == pid] if pid else data['flowcharts'])


@bp.route('/api/flowcharts', methods=['POST'])
def add_flowchart():
    data = load_data()
    fc = (request.get_json(silent=True) or {}); fc['id'] = str(uuid.uuid4())
    data['flowcharts'].append(fc); save_data(data); return jsonify(fc), 201


@bp.route('/api/flowcharts/<fid>', methods=['PUT'])
def update_flowchart(fid):
    data = load_data()
    for i, fc in enumerate(data['flowcharts']):
        if fc['id'] == fid:
            payload = (request.get_json(silent=True) or {}); payload['id'] = fid
            data['flowcharts'][i].update(payload); save_data(data); return jsonify(data['flowcharts'][i])
    return jsonify({'error': 'not found'}), 404


@bp.route('/api/flowcharts/<fid>', methods=['DELETE'])
def delete_flowchart(fid):
    data = load_data()
    _delete_records(data, 'flowcharts', lambda f: f['id'] == fid)
    save_data(data); return jsonify({'ok': True})


@bp.route('/api/uml', methods=['GET'])
def get_uml():
    data = load_data(); pid = request.args.get('project')
    return jsonify([d for d in data.get('uml', []) if d.get('project_id') == pid] if pid else data.get('uml', []))


@bp.route('/api/uml', methods=['POST'])
def add_uml():
    data = load_data()
    diag = (request.get_json(silent=True) or {}); diag['id'] = str(uuid.uuid4())
    data.setdefault('uml', []).append(diag); save_data(data); return jsonify(diag), 201


@bp.route('/api/uml/<did>', methods=['PUT'])
def update_uml(did):
    data = load_data()
    for i, d in enumerate(data.get('uml', [])):
        if d['id'] == did:
            payload = (request.get_json(silent=True) or {}); payload['id'] = did
            data['uml'][i].update(payload); save_data(data); return jsonify(data['uml'][i])
    return jsonify({'error': 'not found'}), 404


@bp.route('/api/uml/<did>', methods=['DELETE'])
def delete_uml(did):
    data = load_data()
    _delete_records(data, 'uml', lambda d: d['id'] == did)
    save_data(data); return jsonify({'ok': True})


@bp.route('/api/versions', methods=['GET'])
def get_versions():
    data = load_data(); pid = request.args.get('project')
    return jsonify([v for v in data['versions'] if v.get('project_id') == pid] if pid else data['versions'])


@bp.route('/api/versions', methods=['POST'])
def add_version():
    data = load_data()
    v = (request.get_json(silent=True) or {}); v['id'] = str(uuid.uuid4()); v['created_at'] = now()
    data['versions'].append(v); save_data(data); return jsonify(v), 201


@bp.route('/api/versions/<vid>', methods=['PUT'])
def update_version(vid):
    data = load_data()
    for i, v in enumerate(data['versions']):
        if v['id'] == vid: data['versions'][i].update((request.get_json(silent=True) or {})); save_data(data); return jsonify(data['versions'][i])
    return jsonify({'error': 'not found'}), 404


@bp.route('/api/versions/<vid>', methods=['DELETE'])
def delete_version(vid):
    data = load_data()
    _delete_records(data, 'versions', lambda v: v['id'] == vid)
    save_data(data); return jsonify({'ok': True})


@bp.route('/api/mapa', methods=['GET'])
def get_mapa():
    data = load_data()
    pid  = request.args.get('project')
    mid  = request.args.get('mapa_id')
    cards = data['mapa']
    if pid:  cards = [c for c in cards if c.get('project_id') == pid]
    if mid:  cards = [c for c in cards if c.get('mapa_id') == mid]
    return jsonify(cards)


@bp.route('/api/mapa', methods=['POST'])
def add_mapa():
    data = load_data()
    m = (request.get_json(silent=True) or {}); m['id'] = str(uuid.uuid4()); m['created_at'] = now()
    data['mapa'].append(m); save_data(data); return jsonify(m), 201


@bp.route('/api/mapa/<mid>', methods=['PUT'])
def update_mapa(mid):
    data = load_data()
    for i, m in enumerate(data['mapa']):
        if m['id'] == mid: data['mapa'][i].update((request.get_json(silent=True) or {})); save_data(data); return jsonify(data['mapa'][i])
    return jsonify({'error': 'not found'}), 404


@bp.route('/api/mapa/<mid>', methods=['DELETE'])
def delete_mapa(mid):
    data = load_data()
    _delete_records(data, 'mapa', lambda m: m['id'] == mid)
    save_data(data); return jsonify({'ok': True})


@bp.route('/api/mapas', methods=['GET'])
def get_mapas():
    data = load_data(); pid = request.args.get('project')
    return jsonify([m for m in data['mapas'] if m.get('project_id') == pid] if pid else data['mapas'])


@bp.route('/api/mapas', methods=['POST'])
def add_mapas():
    data = load_data()
    m = (request.get_json(silent=True) or {}); m['id'] = str(uuid.uuid4()); m['created_at'] = now()
    data['mapas'].append(m); save_data(data); return jsonify(m), 201


@bp.route('/api/mapas/<mid>', methods=['PUT'])
def update_mapas(mid):
    data = load_data()
    for i, m in enumerate(data['mapas']):
        if m['id'] == mid: data['mapas'][i].update((request.get_json(silent=True) or {})); save_data(data); return jsonify(data['mapas'][i])
    return jsonify({'error': 'not found'}), 404


@bp.route('/api/mapas/<mid>', methods=['DELETE'])
def delete_mapas(mid):
    data = load_data()
    _delete_records(data, 'mapas', lambda m: m['id'] == mid)
    _delete_records(data, 'mapa', lambda c: c.get('mapa_id') == mid)
    save_data(data); return jsonify({'ok': True})


@bp.route('/api/mapas/<mid>/import-orphans', methods=['POST'])
def import_orphans(mid):
    data = load_data()
    pid  = (request.get_json(silent=True) or {}).get('project_id','')
    count = 0
    for i, c in enumerate(data['mapa']):
        if c.get('project_id') == pid and not c.get('mapa_id'):
            data['mapa'][i]['mapa_id'] = mid
            count += 1
    save_data(data)
    return jsonify({'ok': True, 'count': count})


@bp.route('/api/rotina/ciclos', methods=['GET'])
def get_rotina_ciclos():
    data = load_data()
    data.setdefault('rotina_ciclos', [])
    return jsonify(sorted(data['rotina_ciclos'], key=lambda c: c.get('mes',''), reverse=True))


@bp.route('/api/rotina/ciclos', methods=['POST'])
def add_rotina_ciclo():
    data = load_data()
    data.setdefault('rotina_ciclos', [])
    c = (request.get_json(silent=True) or {}) or {}
    c['id'] = str(uuid.uuid4())
    c['created_at'] = now()
    data['rotina_ciclos'].append(c)
    save_data(data)
    return jsonify(c), 201


@bp.route('/api/rotina/ciclos/<cid>', methods=['DELETE'])
def delete_rotina_ciclo(cid):
    data = load_data()
    _delete_records(data, 'rotina_ciclos', lambda c: c['id'] == cid)
    _delete_records(data, 'rotina_tarefas', lambda t: t.get('ciclo_id') == cid)
    save_data(data)
    return jsonify({'ok': True})


@bp.route('/api/rotina/tarefas', methods=['GET'])
def get_rotina_tarefas():
    data = load_data()
    cid = request.args.get('ciclo_id')
    tarefas = data.get('rotina_tarefas', [])
    if cid:
        tarefas = [t for t in tarefas if t.get('ciclo_id') == cid]
    return jsonify(tarefas)


@bp.route('/api/rotina/tarefas', methods=['POST'])
def add_rotina_tarefa():
    data = load_data()
    data.setdefault('rotina_tarefas', [])
    t = (request.get_json(silent=True) or {}) or {}
    t['id'] = str(uuid.uuid4())
    t['created_at'] = now()
    data['rotina_tarefas'].append(t)
    save_data(data)
    return jsonify(t), 201


@bp.route('/api/rotina/tarefas/<tid>', methods=['PUT'])
def update_rotina_tarefa(tid):
    data = load_data()
    for i, t in enumerate(data.get('rotina_tarefas', [])):
        if t['id'] == tid:
            data['rotina_tarefas'][i] = {**t, **(request.get_json(silent=True) or {}), 'id': tid}
            save_data(data)
            return jsonify(data['rotina_tarefas'][i])
    return jsonify({'error': 'not found'}), 404


@bp.route('/api/rotina/tarefas/<tid>', methods=['DELETE'])
def delete_rotina_tarefa(tid):
    data = load_data()
    _delete_records(data, 'rotina_tarefas', lambda t: t['id'] == tid)
    save_data(data)
    return jsonify({'ok': True})


@bp.route('/api/rotina/ciclos/<cid>/clonar', methods=['POST'])
def clonar_rotina_ciclo(cid):
    data = load_data()
    origem = (request.get_json(silent=True) or {}).get('origem_ciclo_id')
    tarefas_origem = [t for t in data.get('rotina_tarefas',[]) if t.get('ciclo_id') == origem]
    token, _ = _get_token()
    user = _get_current_user(token)
    novas = []
    for t in tarefas_origem:
        nova = {**t, 'id': str(uuid.uuid4()), 'ciclo_id': cid,
                'status': 'pendente', 'nota': '', 'data_real': '', 'created_at': now()}
        nova['owner_id'] = user['id']
        nova['owner_email'] = user.get('email', '').lower()
        novas.append(nova)
    data.setdefault('rotina_tarefas', []).extend(novas)
    save_data(data)
    return jsonify(novas), 201


@bp.route('/api/rotina/processo', methods=['GET'])
def get_rotina_processo():
    data = load_data()
    return jsonify(data.get('rot_processo', {}))


@bp.route('/api/rotina/processo', methods=['PUT'])
def put_rotina_processo():
    data = load_data()
    data['rot_processo'] = (request.get_json(silent=True) or {}) or {}
    save_data(data)
    return jsonify(data['rot_processo'])


@bp.route('/api/seed', methods=['POST'])
def seed():
    """Create a generic demo without contacts or personal/business data."""
    data, err = _admin_required()
    if err:
        return err
    if data['projects']:
        return jsonify({'ok': True, 'count': 0})
    token, _ = _get_token()
    user = _get_current_user(token)
    pid = str(uuid.uuid4())
    data['projects'].append({
        'id': pid, 'name': 'Projeto de exemplo', 'created_at': now(),
        'owner_id': user['id'], 'owner_email': user.get('email', '').lower(),
        'color': '#22d3ee', 'icon': '📋',
    })
    for title, status in [('Planejar atividade', 'backlog'),
                          ('Executar atividade', 'andamento'),
                          ('Revisar entrega', 'concluido')]:
        data['items'].append({
            'id': str(uuid.uuid4()), 'project_id': pid, 'titulo': title,
            'status': status, 'created_at': now(), 'owner_id': user['id'],
        })
    save_data(data)
    return jsonify({'ok': True, 'count': 3, 'contacts': 0})
