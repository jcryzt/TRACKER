"""
conftest.py — Fixtures compartilhadas para todos os testes do TRACKER.

Estratégia:
  1. Mockar o módulo config ANTES de importar app.py (evita ImportError).
  2. Redirecionar KIT_DIR, BASE_DIR, SEED_DIR e CONFIG_FILE para tmp_path.
  3. Mockar _get_token() e _get_current_user() para dispensar MSAL.
  4. Expor fixture `ctx` com helpers: set_user(), write_data(), write_config().
"""

import sys
import types
import json
import os
from datetime import datetime, timezone, timedelta
from unittest.mock import patch

import pytest

# ── 1. sys.path: garante que o app.py seja importável de qualquer lugar ────────
_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

# ── 2. Mock do config.py ANTES de importar o app ─────────────────────────────
_mock_config = types.ModuleType("config")
_mock_config.AAD_CLIENT_ID = "test-client-id"
_mock_config.AAD_AUTHORITY = "https://login.microsoftonline.com/common"
_mock_config.SCOPES = ["https://graph.microsoft.com/.default"]
_mock_config.SP_HOST = "test.sharepoint.com"
_mock_config.SP_SITE = "testsite"
_mock_config.SP_FOLDER = "TRACKER"
_mock_config.SP_SEEDS = "seeds"
_mock_config.PORT = 5000
_mock_config.HOST = "127.0.0.1"
_mock_config.ONEDRIVE_PATH = ""
sys.modules["config"] = _mock_config

# ── 3. Agora importa o módulo da aplicação ────────────────────────────────────
import app as tracker_app  # noqa: E402

# ── Usuários de teste reutilizáveis ───────────────────────────────────────────
ADMIN  = {"id": "u-admin",  "name": "Admin User",  "email": "admin@example.invalid",  "initials": "AU"}
LIDER  = {"id": "u-lider",  "name": "Lider User",  "email": "lider@example.invalid",  "initials": "LU"}
MEMBRO = {"id": "u-membro", "name": "Membro User", "email": "membro@example.invalid", "initials": "MU"}
OTHER  = {"id": "u-other",  "name": "Other User",  "email": "other@example.invalid",  "initials": "OU"}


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


class TestContext:
    """Contexto de teste exposto pela fixture `ctx`."""

    def __init__(self, kit_dir, tmp_path, client, current_user_ref, reset_fn):
        self.kit  = kit_dir
        self.base = tmp_path
        self.client = client
        self._user_ref = current_user_ref
        self._reset = reset_fn

    def set_user(self, user: dict):
        """Troca o usuário autenticado para o próximo request."""
        self._user_ref.clear()
        self._user_ref.update(user)

    def write_data(self, data: dict, filename: str = "tracker_test_data.json"):
        """Escreve um arquivo de dados em KIT_DIR e invalida o cache."""
        if "_modified_at" not in data:
            data["_modified_at"] = _ts()
        path = self.kit / filename
        path.write_text(json.dumps(data), encoding="utf-8")
        self._reset()

    def write_config(self, cfg: dict):
        """Escreve config.json (plain JSON) e invalida o cache."""
        path = self.base / "config.json"
        path.write_text(json.dumps(cfg), encoding="utf-8")
        tracker_app._cfg_cache["cfg"] = None
        tracker_app._cfg_cache["ts"]  = 0.0

    def reset(self):
        """Invalida todos os caches de dados e configuração."""
        self._reset()


@pytest.fixture
def ctx(tmp_path, monkeypatch):
    """
    Fixture principal: cliente Flask isolado com diretórios temporários e auth mockada.

    Uso típico:
        def test_algo(ctx):
            ctx.set_user(MEMBRO)
            ctx.write_data(make_data(items=[...]))
            r = ctx.client.put('/api/items/i1', json={...})
            assert r.status_code == 200
    """
    kit_dir  = tmp_path / "kit"
    kit_dir.mkdir()
    seed_dir = tmp_path / "seeds"
    seed_dir.mkdir()

    # Redireciona variáveis de diretório do módulo para o diretório temporário
    monkeypatch.setattr(tracker_app, "BASE_DIR",            str(tmp_path))
    monkeypatch.setattr(tracker_app, "KIT_DIR",             str(kit_dir))
    monkeypatch.setattr(tracker_app, "DATA_FILE",           str(kit_dir / "tracker_data.json"))
    monkeypatch.setattr(tracker_app, "SEED_DIR",            str(seed_dir))
    monkeypatch.setattr(tracker_app, "TRACKER_CONFIG_FILE", str(tmp_path / "tracker_config.json"))
    monkeypatch.setattr(tracker_app, "CONFIG_FILE",         str(tmp_path / "config.json"))
    monkeypatch.setattr(tracker_app, "ONEDRIVE_PATH",       "")
    monkeypatch.setattr(tracker_app, "SP_CONFIG_FILE",      str(tmp_path / "sp_config.json"))

    # Usuário atual (dict mutável — testes chamam ctx.set_user() para trocar)
    _current_user: dict = dict(ADMIN)

    def _reset_caches():
        monkeypatch.setattr(tracker_app, "_data_cache", None)
        monkeypatch.setattr(tracker_app, "_cache_ts",   0.0)
        tracker_app._tracker_cfg_cache["cfg"] = None
        tracker_app._tracker_cfg_cache["ts"]  = 0.0
        tracker_app._cfg_cache["cfg"] = None
        tracker_app._cfg_cache["ts"]  = 0.0
        tracker_app._user_cache["user"] = None
        tracker_app._user_cache["ts"]   = 0.0

    with (
        patch.object(tracker_app, "_get_token",        return_value=("fake-token", None)),
        patch.object(tracker_app, "_get_current_user", return_value=_current_user),
    ):
        with tracker_app.app.test_client() as client:
            _reset_caches()
            context = TestContext(kit_dir, tmp_path, client, _current_user, _reset_caches)
            yield context
