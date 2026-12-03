"""Microsoft login with a separate server-side session for each browser."""
import hashlib
import json
import secrets
import time

from flask import Blueprint, abort, current_app, g, jsonify, redirect, render_template, request, session

import database
import services

bp = Blueprint('auth', __name__)


def _key(sid):
    return hashlib.sha256(sid.encode()).hexdigest()


def session_data():
    sid = session.get('sid')
    if not isinstance(sid, str):
        return None
    row = database.get_db().execute('SELECT payload FROM sessions WHERE id=? AND expires>?',
                                    (_key(sid), time.time())).fetchone()
    return json.loads(row['payload']) if row else None


def create_session(payload, lifetime=None):
    database.get_db().execute('DELETE FROM sessions WHERE expires<=?', (time.time(),))
    sid = secrets.token_urlsafe(32)
    payload = {**payload, 'csrf': secrets.token_urlsafe(32)}
    database.get_db().execute('INSERT INTO sessions VALUES (?, ?, ?)',
        (_key(sid), json.dumps(payload), time.time() + (lifetime or current_app.config['SESSION_SECONDS'])))
    session.clear()
    session['sid'] = sid
    return payload


def destroy_session():
    sid = session.get('sid')
    if isinstance(sid, str):
        database.get_db().execute('DELETE FROM sessions WHERE id=?', (_key(sid),))
    session.clear()


def current_user():
    payload = session_data()
    user = (payload or {}).get('user')
    if not user:
        return None
    return {**user, 'role': services._get_user_role(user['id'], email=user['email'])}


def csrf_token():
    return (session_data() or {}).get('csrf', '')


def _client():
    import msal
    cfg = current_app.config
    if not all(cfg.get(k) for k in ('AAD_CLIENT_ID', 'AAD_CLIENT_SECRET', 'AAD_TENANT_ID', 'REDIRECT_URI')):
        abort(503, 'O administrador precisa configurar o login Microsoft deste servidor')
    return msal.ConfidentialClientApplication(
        cfg['AAD_CLIENT_ID'], client_credential=cfg['AAD_CLIENT_SECRET'],
        authority='https://login.microsoftonline.com/' + cfg['AAD_TENANT_ID'])


@bp.get('/auth')
def login_page():
    if current_user():
        return redirect('/')
    configured = all(current_app.config.get(k) for k in
                     ('AAD_CLIENT_ID', 'AAD_CLIENT_SECRET', 'AAD_TENANT_ID', 'REDIRECT_URI'))
    return render_template('auth.html', configured=configured)


@bp.get('/auth/login')
def login():
    flow = _client().initiate_auth_code_flow(scopes=[], redirect_uri=current_app.config['REDIRECT_URI'])
    if not flow.get('auth_uri'):
        abort(502, 'Não foi possível iniciar o login Microsoft')
    destroy_session()
    create_session({'flow': flow}, lifetime=600)
    return redirect(flow['auth_uri'])


@bp.get('/auth/callback')
def callback():
    payload = session_data() or {}
    flow = payload.get('flow')
    if not flow:
        abort(400, 'Login expirado. Inicie novamente.')
    try:
        result = _client().acquire_token_by_auth_code_flow(flow, request.args)
    except ValueError:
        abort(400, 'Resposta de login inválida. Inicie novamente.')
    claims = result.get('id_token_claims') or {}
    if result.get('error') or not claims.get('oid') or claims.get('tid') != current_app.config['AAD_TENANT_ID']:
        abort(401, 'Não foi possível validar a identidade Microsoft')
    email = (claims.get('preferred_username') or claims.get('email') or '').strip().lower()
    if not email:
        abort(401, 'A conta Microsoft não informou um email')
    name = claims.get('name') or email.split('@')[0]
    identity = {'id': claims['oid'], 'email': email, 'name': name,
                'initials': ''.join(word[0] for word in name.split()[:2]).upper()}
    with database.transaction(database.get_db()):
        services.register_user(identity, current_app.config.get('ADMIN_EMAIL', ''))
        destroy_session()
        create_session({'user': identity})
    # Neither access tokens nor ID tokens are written to browser cookies.
    return redirect('/')


@bp.get('/api/auth/status')
def status():
    user = current_user()
    return jsonify(connected=bool(user), user=user, csrf_token=csrf_token(), mode='central')


@bp.post('/api/auth/logout')
def logout():
    destroy_session()
    return jsonify(ok=True)


def require_identity():
    if not request.path.startswith('/api/') or request.path == '/api/auth/status':
        return
    g.user = current_user()
    if not g.user:
        return jsonify(error='Não autenticado', code='UNAUTHENTICATED'), 401
    g.user_email = g.user['email']
    if request.method in ('POST', 'PUT', 'PATCH', 'DELETE'):
        expected = csrf_token()
        provided = request.headers.get('X-CSRF-Token', '')
        if not expected or not secrets.compare_digest(expected, provided):
            abort(403, 'Sessão inválida. Atualize a página e tente novamente.')


def init_app(app):
    app.before_request(require_identity)
    app.register_blueprint(bp)
