"""Isolated central database and authenticated browser sessions for tests."""
import json
import secrets
from datetime import datetime, timezone, timedelta

import pytest
from app import create_app
import auth
import database
import services

ADMIN = {'id': 'u-admin', 'name': 'Admin User', 'email': 'admin@example.invalid', 'initials': 'AU'}
LIDER = {'id': 'u-lider', 'name': 'Lider User', 'email': 'lider@example.invalid', 'initials': 'LU'}
MEMBRO = {'id': 'u-membro', 'name': 'Member User', 'email': 'membro@example.invalid', 'initials': 'MU'}
OTHER = {'id': 'u-other', 'name': 'Other User', 'email': 'other@example.invalid', 'initials': 'OU'}


def _ts(offset_seconds: int = 0) -> str:
    """Retorna timestamp ISO 8601 UTC com offset opcional em segundos."""
    t = datetime.now(timezone.utc) + timedelta(seconds=offset_seconds)
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")

def make_data(projects=None, items=None, users=None, ts_offset=0, **kwargs) -> dict:
    """Cria um dataset mínimo válido para testes."""
    d = {
        "projects":     projects   or [],
        "items":        items      or [],
        "users":        users      or [],
        "flowcharts":   [],
        "versions":     [],
        "mapa":         [],
        "contacts":     [],
        "calendario":   [],
        "recebimentos": [],
        "_modified_at": _ts(ts_offset),
    }
    d.update(kwargs)
    return d

def make_config(usuarios=None, analysts=None, project_permissions=None) -> dict:
    """Cria um dict no formato novo do config.json (plain JSON, sem criptografia).

    Aceita tanto o novo formato (usuarios=[...]) quanto os parâmetros legados
    (analysts, project_permissions) para manter retrocompatibilidade nos testes.
    Ambos são convertidos para {usuarios: [...]}.
    """
    us: dict = {}  # email_lower → entrada

    # Novo formato direto
    for u in (usuarios or []):
        e = (u.get('email') or '').lower()
        us[e] = {
            'email': e,
            'papel': u.get('papel', 'membro'),
            'projetos_dono':   list(u.get('projetos_dono',   [])),
            'projetos_acesso': list(u.get('projetos_acesso', [])),
        }

    # Legado: analysts=[{email, role}]
    for a in (analysts or []):
        e = (a.get('email') or '').lower()
        if e not in us:
            us[e] = {'email': e, 'papel': 'membro', 'projetos_dono': [], 'projetos_acesso': []}
        us[e]['papel'] = a.get('role', 'membro')

    # Legado: project_permissions={pid: {owners:[...], allowed:[...]}}
    for pid, perms in (project_permissions or {}).items():
        for email in perms.get('owners', []):
            e = email.lower()
            if e not in us:
                us[e] = {'email': e, 'papel': 'membro', 'projetos_dono': [], 'projetos_acesso': []}
            if pid not in us[e]['projetos_dono']:
                us[e]['projetos_dono'].append(pid)
                # remove de acesso se estava lá
                us[e]['projetos_acesso'] = [p for p in us[e]['projetos_acesso'] if p != pid]
        for email in perms.get('allowed', []):
            e = email.lower()
            if e not in us:
                us[e] = {'email': e, 'papel': 'membro', 'projetos_dono': [], 'projetos_acesso': []}
            if pid not in us[e]['projetos_dono'] and pid not in us[e]['projetos_acesso']:
                us[e]['projetos_acesso'].append(pid)

    return {'usuarios': list(us.values())}

_plain_config = make_config

def make_config(*args, **kwargs):
    cfg = _plain_config(*args, **kwargs)
    existing = {u['email'] for u in cfg['usuarios']}
    for identity, role in ((ADMIN, 'admin'), (LIDER, 'lider')):
        if identity['email'] not in existing:
            cfg['usuarios'].append({'email': identity['email'], 'papel': role,
                                    'projetos_dono': [], 'projetos_acesso': []})
    return cfg


class TestContext:
    __test__ = False
    def __init__(self, app, base):
        self.app = app
        self.base = base
        self.kit = base / 'kit'
        self.kit.mkdir(parents=True, exist_ok=True)
        self.client = app.test_client()
        self.write_config(make_config())
        self.set_user(ADMIN)

    def set_user(self, user):
        sid = secrets.token_urlsafe(32)
        csrf = secrets.token_urlsafe(32)
        payload = {'user': dict(user), 'csrf': csrf}
        database.get_db().execute('INSERT INTO sessions VALUES (?, ?, ?)',
                                  (auth._key(sid), json.dumps(payload), __import__('time').time()+3600))
        with self.client.session_transaction() as signed:
            signed.clear()
            signed['sid'] = sid
        self.client.environ_base['HTTP_X_CSRF_TOKEN'] = csrf

    def write_data(self, data, filename=None):
        with database.transaction(database.get_db()):
            database.write_state(data)

    def write_config(self, cfg):
        services._save_config(cfg)

    def reset(self):
        # The central store reads committed database state; there is no JSON cache.
        pass


@pytest.fixture
def ctx(tmp_path):
    app = create_app({'TESTING': True, 'SECRET_KEY': secrets.token_hex(32),
        'DATABASE': str(tmp_path / 'tracker.sqlite3'), 'DATA_DIR': str(tmp_path),
        'SESSION_COOKIE_SECURE': False, 'ADMIN_EMAIL': ADMIN['email']})
    with app.app_context():
        yield TestContext(app, tmp_path)
