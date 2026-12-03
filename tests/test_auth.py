"""Authentication tests use a simulated Microsoft provider, never a real account."""
from urllib.parse import urlparse, parse_qs

import pytest

import auth
import database
from app import create_app
from tests.conftest import ADMIN


class Provider:
    def initiate_auth_code_flow(self, scopes, redirect_uri):
        return {'auth_uri': 'https://identity.example.invalid/login?state=valid',
                'state': 'valid', 'code_verifier': 'test-only-verifier'}

    def acquire_token_by_auth_code_flow(self, flow, response):
        if flow['state'] != response.get('state'):
            raise ValueError('state mismatch')
        return {'id_token_claims': {'oid': 'provider-user', 'tid': 'test-tenant',
                'name': 'Example User', 'preferred_username': 'user@example.invalid'}}


def anonymous_client(ctx):
    return ctx.app.test_client()


def test_oidc_login_rotates_session_and_keeps_flow_server_side(ctx, monkeypatch):
    ctx.app.config.update(AAD_TENANT_ID='test-tenant', REDIRECT_URI='https://tracker.example.invalid/auth/callback')
    monkeypatch.setattr(auth, '_client', lambda: Provider())
    client = anonymous_client(ctx)
    response = client.get('/auth/login')
    assert response.status_code == 302
    assert urlparse(response.location).hostname == 'identity.example.invalid'
    with client.session_transaction() as cookie:
        initial_sid = cookie['sid']
        assert set(cookie) == {'sid'}
    response = client.get('/auth/callback?state=valid&code=example-code')
    assert response.status_code == 302 and response.location == '/'
    with client.session_transaction() as cookie:
        assert cookie['sid'] != initial_sid
        assert set(cookie) == {'sid'}
    status = client.get('/api/auth/status').get_json()
    assert status['connected'] and status['user']['email'] == 'user@example.invalid'
    assert status['user']['role'] == 'membro'
    assert database.get_db().execute('SELECT 1 FROM sessions WHERE id=?', (auth._key(initial_sid),)).fetchone() is None


def test_oidc_rejects_bad_state_and_wrong_tenant(ctx, monkeypatch):
    ctx.app.config['AAD_TENANT_ID'] = 'different-tenant'
    monkeypatch.setattr(auth, '_client', lambda: Provider())
    client = anonymous_client(ctx)
    client.get('/auth/login')
    assert client.get('/auth/callback?state=wrong&code=example').status_code == 400
    assert client.get('/auth/callback?state=valid&code=example').status_code == 401
    assert client.get('/api/projects').status_code == 401


def test_expired_login_and_session_are_rejected(ctx):
    client = anonymous_client(ctx)
    assert client.get('/auth/callback?state=valid').status_code == 400
    database.get_db().execute('UPDATE sessions SET expires=0')
    assert ctx.client.get('/api/projects').status_code == 401


def test_root_and_login_render_without_exposing_server_configuration(ctx):
    page = ctx.client.get('/')
    assert page.status_code == 200
    text = page.get_data(as_text=True)
    assert '/static/js/main.js' in text and '/static/tracker.css' in text
    assert 'window.TRACKER_CSRF=' in text
    assert 'shutdownServer()' not in text and 'doSpDownload(' not in text
    assert page.headers['Cache-Control'] == 'no-store'
    client = anonymous_client(ctx)
    assert client.get('/').status_code == 302
    assert 'servidor local' in client.get('/auth').get_data(as_text=True)
    assert client.get('/auth/login').status_code == 503


def test_server_requires_random_secret_and_local_database(tmp_path, monkeypatch):
    monkeypatch.delenv('TRACKER_SECRET_KEY', raising=False)
    with pytest.raises(RuntimeError, match='SECRET_KEY'):
        create_app({'TESTING': True, 'SECRET_KEY': '', 'DATABASE': str(tmp_path / 'test.db')})
    with pytest.raises(RuntimeError, match='OneDrive'):
        create_app({'SECRET_KEY': 'a' * 64, 'DATABASE': str(tmp_path / 'OneDrive' / 'test.db')})


def test_demo_contains_no_contacts(ctx):
    assert ctx.client.post('/api/seed', json={}).get_json()['count'] == 3
    assert ctx.client.get('/api/contacts').get_json() == []


def test_dev_login_is_off_by_default(ctx):
    ctx.client.post('/api/auth/logout')
    assert ctx.client.get('/auth/dev-login').status_code == 404


def test_dev_login_only_from_this_machine(tmp_path):
    from app import create_app
    import secrets as _secrets
    base = {'TESTING': True, 'SECRET_KEY': _secrets.token_hex(32), 'DATABASE': str(tmp_path / 'db.sqlite3'),
            'DATA_DIR': str(tmp_path), 'SESSION_COOKIE_SECURE': False, 'DEV_LOGIN': True,
            'DEV_EMAIL': 'teste@exemplo.com', 'HOST': '127.0.0.1',
            'AAD_CLIENT_ID': '', 'AAD_CLIENT_SECRET': '', 'AAD_TENANT_ID': ''}
    for bad in ({'HOST': '0.0.0.0'}, {'AAD_CLIENT_ID': 'x'}, {'DEV_EMAIL': ''}):
        with pytest.raises(RuntimeError):
            create_app({**base, **bad})
    app = create_app(base)
    client = app.test_client()
    assert client.get('/auth/dev-login', environ_base={'REMOTE_ADDR': '10.0.0.5'}).status_code == 404
    assert client.get('/auth/dev-login').status_code == 302
    me = client.get('/api/me').get_json()
    assert me['email'] == 'teste@exemplo.com' and me['role'] == 'admin'
