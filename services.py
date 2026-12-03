"""Business rules shared by HTTP routes, authentication and migration."""
import uuid
from datetime import datetime, timezone

from flask import abort, g

import database

ROLES = ('admin', 'lider', 'membro')


def now():
    return datetime.now().strftime('%d/%m/%Y')


def utcnow():
    return datetime.now(timezone.utc).isoformat()


def load_data():
    return database.read_state()


def save_data(data):
    database.write_state(data)


def _load_config():
    return database.setting('permissions', {'usuarios': []})


def _save_config(cfg):
    users = cfg.get('usuarios')
    if not isinstance(users, list):
        abort(400, 'Lista de usuários inválida')
    emails = set()
    for user in users:
        if not isinstance(user, dict) or not isinstance(user.get('email'), str) or '@' not in user['email']:
            abort(400, 'Email obrigatório para cada usuário')
        for key in ('emails', 'projetos_dono', 'projetos_acesso'):
            if not isinstance(user.get(key, []), list) or not all(isinstance(v, str) for v in user.get(key, [])):
                abort(400, 'Lista inválida: ' + key)
        if user.get('papel', 'membro') not in ROLES:
            abort(400, 'Papel inválido')
        for email in _config_user_emails(user):
            if email in emails:
                abort(400, 'Email ou alias duplicado')
            emails.add(email)
    database.set_setting('permissions', cfg)


def _config_user_emails(user):
    return list(dict.fromkeys(e.strip().lower() for e in
                [user.get('email', ''), *user.get('emails', [])] if e and e.strip()))


def _find_config_user(email):
    return next((u for u in _load_config()['usuarios']
                 if (email or '').lower() in _config_user_emails(u)), None)


def _get_user_role(user_id, data=None, email=None):
    data = data if data is not None else load_data()
    record = next((u for u in data['users'] if u['id'] == user_id), {})
    configured = _find_config_user(email or record.get('email', ''))
    # Central mode never trusts roles copied into a user's data record.
    role = configured.get('papel', 'membro') if configured else 'membro'
    return role if role in ROLES else 'membro'


def _get_role_from_config(email):
    configured = _find_config_user(email)
    return configured.get('papel', 'membro') if configured else 'membro'


def _get_project_perms(pid):
    owners, allowed = [], []
    for user in _load_config()['usuarios']:
        if pid in user.get('projetos_dono', []):
            owners.extend(_config_user_emails(user))
        if pid in user.get('projetos_acesso', []):
            allowed.extend(_config_user_emails(user))
    return {'owners': owners, 'allowed': allowed}


def _can_edit_project(email, pid, data=None, owners_only=False):
    email = (email or '').lower()
    if not email:
        return False
    perms = _get_project_perms(pid)
    if email in perms['owners'] or (not owners_only and email in perms['allowed']):
        return True
    project = next((p for p in (data or load_data())['projects'] if p['id'] == pid), {})
    return project.get('owner_email', '').lower() == email


def _add_project_perm(pid, email, perm_type):
    if perm_type not in ('owners', 'allowed'):
        abort(400, 'Permissão inválida')
    cfg = _load_config()
    email = email.strip().lower()
    user = next((u for u in cfg['usuarios'] if email in _config_user_emails(u)), None)
    if user is None:
        user = {'email': email, 'papel': 'membro', 'projetos_dono': [], 'projetos_acesso': []}
        cfg['usuarios'].append(user)
    for key in ('projetos_dono', 'projetos_acesso'):
        user[key] = [p for p in user.get(key, []) if p != pid]
    user['projetos_dono' if perm_type == 'owners' else 'projetos_acesso'].append(pid)
    _save_config(cfg)


def _remove_project_perm(pid, email):
    cfg = _load_config()
    for user in cfg['usuarios']:
        if email.strip().lower() in _config_user_emails(user):
            for key in ('projetos_dono', 'projetos_acesso'):
                user[key] = [p for p in user.get(key, []) if p != pid]
    _save_config(cfg)


def _can_change_resource(user, resource, data):
    if _get_user_role(user['id'], data, user['email']) in ('admin', 'lider'):
        return True
    if resource.get('owner_id') == user['id'] or resource.get('owner_email') == user['email']:
        return True
    return bool(resource.get('project_id') and
                _can_edit_project(user['email'], resource['project_id'], data))


def _delete_records(data, collection, predicate):
    data[collection] = [obj for obj in data.get(collection, []) if not predicate(obj)]


def _admin_required():
    if g.user['role'] != 'admin':
        abort(403, 'Apenas administradores podem realizar esta ação')
    return load_data(), None


def _lider_or_admin_required():
    if g.user['role'] not in ('admin', 'lider'):
        abort(403, 'Apenas líderes e administradores podem realizar esta ação')
    return load_data(), None


def _get_token():
    # Compatibility adapter for the preserved business handlers; no shared token.
    return (True, None) if g.get('user') else (None, 'UNAUTHENTICATED')


def _get_current_user(token=None):
    return g.get('user')


def register_user(identity, admin_email=''):
    data = load_data()
    configured = _find_config_user(identity['email'])
    if configured is None and admin_email and identity['email'] == admin_email.lower():
        cfg = _load_config()
        # Bootstrap once; a subsequent explicit demotion remains authoritative.
        cfg['usuarios'].append({'email': identity['email'], 'papel': 'admin',
                                'projetos_dono': [], 'projetos_acesso': []})
        _save_config(cfg)
    record = next((u for u in data['users'] if u['id'] == identity['id']), None)
    if record is None:
        record = {'id': identity['id']}
        data['users'].append(record)
    record.update(identity)
    record['role'] = _get_role_from_config(identity['email'])
    record['last_seen'] = utcnow()
    save_data(data)
    return record
