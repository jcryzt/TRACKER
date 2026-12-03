"""Server configuration from environment; no credentials in source control."""
import os
from pathlib import Path


def load_environment(path):
    """Read literal KEY=value entries; never evaluate shell commands or expand values."""
    path = Path(path)
    if not path.exists():
        return
    for number, line in enumerate(path.read_text(encoding='utf-8-sig').splitlines(), 1):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        key, separator, value = line.partition('=')
        key, value = key.strip(), value.strip()
        if not separator or not key.startswith('TRACKER_') or not key.replace('_', '').isalnum():
            raise ValueError(f'Configuração inválida na linha {number}; use TRACKER_NOME=valor')
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ('"', "'"):
            value = value[1:-1]
        os.environ.setdefault(key, value)


def defaults():
    base = Path(__file__).resolve().parent
    data = Path(os.environ.get('TRACKER_DATA_DIR',
                str(Path(os.environ.get('LOCALAPPDATA', str(Path.home() / '.local' / 'share'))) / 'TrackerServer')))
    return {
        'SECRET_KEY': os.environ.get('TRACKER_SECRET_KEY', ''),
        'DATA_DIR': str(data), 'DATABASE': str(data / 'tracker.sqlite3'),
        'AAD_CLIENT_ID': os.environ.get('TRACKER_CLIENT_ID', ''),
        'AAD_CLIENT_SECRET': os.environ.get('TRACKER_CLIENT_SECRET', ''),
        'AAD_TENANT_ID': os.environ.get('TRACKER_TENANT_ID', ''),
        'REDIRECT_URI': os.environ.get('TRACKER_REDIRECT_URI', ''),
        'ADMIN_EMAIL': os.environ.get('TRACKER_ADMIN_EMAIL', '').lower().strip(),
        'SESSION_COOKIE_HTTPONLY': True, 'SESSION_COOKIE_SAMESITE': 'Lax',
        'SESSION_COOKIE_SECURE': os.environ.get('TRACKER_COOKIE_SECURE', '1') != '0',
        'SESSION_SECONDS': 8 * 3600, 'MAX_CONTENT_LENGTH': 10 * 1024 * 1024,
        'SOURCE_DIR': str(base), 'HOST': os.environ.get('TRACKER_HOST', '127.0.0.1'),
        'PORT': int(os.environ.get('TRACKER_PORT', '5370')),
        # Teste local sem Microsoft: so vale em 127.0.0.1 (ver rodar_local.py).
        'DEV_LOGIN': os.environ.get('TRACKER_DEV_LOGIN', '0') == '1',
        'DEV_EMAIL': os.environ.get('TRACKER_DEV_EMAIL', '').lower().strip(),
        'DEV_NAME': os.environ.get('TRACKER_DEV_NAME', '').strip(),
    }
