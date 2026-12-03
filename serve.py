"""Production entry point for a local Windows or Linux server."""
import logging

from app import create_app


def main():
    from waitress import serve
    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(message)s')
    app = create_app()
    missing = [name for name in ('AAD_CLIENT_ID', 'AAD_CLIENT_SECRET', 'AAD_TENANT_ID', 'REDIRECT_URI')
               if not app.config.get(name)]
    if missing and not app.config.get('DEV_LOGIN'):
        raise RuntimeError('Configure o login Microsoft antes de iniciar: ' + ', '.join(missing))
    import services
    with app.app_context():
        configured_admin = any(u.get('papel') == 'admin' for u in services._load_config()['usuarios'])
    if not configured_admin and not app.config['ADMIN_EMAIL']:
        raise RuntimeError('Defina TRACKER_ADMIN_EMAIL para o primeiro administrador')
    serve(app, host=app.config['HOST'], port=app.config['PORT'], threads=8,
          max_request_body_size=app.config['MAX_CONTENT_LENGTH'])


if __name__ == '__main__':
    main()
