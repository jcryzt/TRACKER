"""Roda o Tracker so neste computador, sem login Microsoft, para testes.

Use rodar_local.bat. O banco fica em %LOCALAPPDATA%\\TrackerTesteLocal, fora do OneDrive.
"""
import os
import secrets
import sys
import threading
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = Path(os.environ.get('LOCALAPPDATA', str(Path.home()))) / 'TrackerTesteLocal'
PORT = os.environ.get('TRACKER_PORT', '5370')


def _saved(name, ask=None):
    path = DATA / name
    if path.exists():
        return path.read_text(encoding='utf-8').strip()
    value = ask() if ask else secrets.token_hex(32)
    path.write_text(value, encoding='utf-8')
    return value


def _email():
    path = DATA / 'usuario.txt'
    email = path.read_text(encoding='utf-8-sig').strip().lower() if path.exists() else ''
    while '@' not in email:
        email = input('Seu email: ').strip().lower()
    path.write_text(email, encoding='utf-8')
    return email


def main():
    DATA.mkdir(parents=True, exist_ok=True)
    email = _email()
    os.environ.update({
        'TRACKER_DEV_LOGIN': '1', 'TRACKER_DEV_EMAIL': email, 'TRACKER_ADMIN_EMAIL': email,
        'TRACKER_HOST': '127.0.0.1', 'TRACKER_PORT': PORT, 'TRACKER_COOKIE_SECURE': '0',
        'TRACKER_DATA_DIR': str(DATA), 'TRACKER_SECRET_KEY': _saved('chave.txt'),
    })
    for key in ('TRACKER_CLIENT_ID', 'TRACKER_CLIENT_SECRET', 'TRACKER_TENANT_ID', 'TRACKER_REDIRECT_URI'):
        os.environ[key] = ''
    sys.path.insert(0, str(ROOT))
    url = 'http://127.0.0.1:' + PORT
    print('\nTracker (teste local) em', url, '- feche esta janela para parar.\n')
    threading.Timer(1.5, webbrowser.open, [url]).start()
    from serve import main as serve_main
    serve_main()


if __name__ == '__main__':
    main()
