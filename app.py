"""Tracker application factory. Start production with python serve.py."""
from pathlib import Path

from flask import Flask, g, jsonify, request
from werkzeug.exceptions import HTTPException

import auth
import database
from settings import defaults, load_environment


def create_app(config=None):
    if not (config or {}).get('TESTING'):
        load_environment(Path(__file__).resolve().parent / '.env')
    app = Flask(__name__)
    app.config.from_mapping(defaults())
    if config:
        app.config.update(config)
    if not app.config['SECRET_KEY'] or len(app.config['SECRET_KEY']) < 32:
        raise RuntimeError('Configure TRACKER_SECRET_KEY with at least 32 random characters')
    if app.config.get('DEV_LOGIN'):
        if app.config['HOST'] not in ('127.0.0.1', 'localhost'):
            raise RuntimeError('Modo de teste local: TRACKER_HOST precisa ser 127.0.0.1')
        if any(app.config.get(k) for k in ('AAD_CLIENT_ID', 'AAD_CLIENT_SECRET', 'AAD_TENANT_ID')):
            raise RuntimeError('Modo de teste local: remova o login Microsoft (TRACKER_CLIENT_*) do ambiente')
        if '@' not in app.config.get('DEV_EMAIL', ''):
            raise RuntimeError('Modo de teste local: informe um email valido em TRACKER_DEV_EMAIL')
    path = Path(app.config['DATABASE']).resolve()
    if not app.testing and (str(path).startswith('\\\\') or any(p.lower().startswith('onedrive') for p in path.parts)):
        raise RuntimeError('Keep the central database on the server local disk, outside OneDrive/network shares')
    app.config['DATABASE'] = str(path)
    app.config['DATA_DIR'] = str(Path(app.config['DATA_DIR']).resolve())
    database.initialize(path)
    app.teardown_appcontext(database.close_db)

    @app.before_request
    def begin_operation():
        if request.path.startswith('/api/') and request.method == 'GET':
            database.get_db().execute('BEGIN IMMEDIATE' if request.path == '/api/me' else 'BEGIN')
        if request.path.startswith('/api/') and request.method in ('POST', 'PUT', 'PATCH', 'DELETE'):
            if request.data and (not request.is_json or not isinstance(request.get_json(silent=True), dict)):
                return jsonify(error='Corpo JSON invalido'), 400
            # Exporting can take 90s; hold no database write lock while Node runs.
            if request.path != '/api/export/ppt':
                database.get_db().execute('BEGIN IMMEDIATE')

    auth.init_app(app)
    from routes import bp
    app.register_blueprint(bp)

    @app.after_request
    def finish_operation(response):
        conn = g.get('db')
        if conn is not None and conn.in_transaction:
            if response.status_code < 400:
                try:
                    conn.commit()
                except Exception:
                    conn.rollback()
                    raise
            else:
                conn.rollback()
        if request.path.startswith(('/api/', '/auth')) or request.path == '/':
            response.headers['Cache-Control'] = 'no-store'
        response.headers['X-Content-Type-Options'] = 'nosniff'
        response.headers['X-Frame-Options'] = 'DENY'
        return response

    @app.errorhandler(Exception)
    def handle_error(error):
        conn = g.get('db')
        if conn is not None and conn.in_transaction:
            conn.rollback()
        code = error.code if isinstance(error, HTTPException) else 500
        if code >= 500:
            app.logger.exception('Tracker operation failed')
        message = error.description if isinstance(error, HTTPException) else 'Nao foi possivel concluir a operacao'
        return jsonify(error=message), code

    from cli import register_commands
    register_commands(app)
    return app


if __name__ == '__main__':
    # Sem .env (servidor nao configurado), "python app.py" abre o modo de teste local.
    if (Path(__file__).resolve().parent / '.env').exists():
        from serve import main
    else:
        from rodar_local import main
    main()
