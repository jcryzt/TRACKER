# -*- mode: python ; coding: utf-8 -*-
# tracker.spec — PyInstaller build para TRACKER v3
# Gera: dist/tracker.exe  (onefile, sem janela de console)

import os
from PyInstaller.utils.hooks import collect_data_files, collect_submodules

block_cipher = None

# ── Recursos a empacotar ──────────────────────────────────────────────────────
datas = [
    ('templates',   'templates'),   # HTML (Jinja2)
    ('static',      'static'),      # CSS, JS, imagens, favicon
    ('seeds',       'seeds'),       # pasta seeds (mantida vazia com .gitkeep)
]

# Dados de pacotes externos que precisam ser incluídos
datas += collect_data_files('msal')
datas += collect_data_files('certifi')

# ── Hidden imports necessários ────────────────────────────────────────────────
hiddenimports = [
    # Flask e extensões
    'flask',
    'flask_limiter',
    'flask_limiter.util',
    'jinja2',
    'jinja2.ext',
    'werkzeug',
    'werkzeug.middleware.proxy_fix',
    # MSAL / autenticação
    'msal',
    'msal.application',
    'msal.token_cache',
    'cryptography',
    'cryptography.fernet',
    'cryptography.hazmat.primitives.kdf.pbkdf2',
    'cryptography.hazmat.primitives.hashes',
    'cryptography.hazmat.backends',
    'cryptography.hazmat.backends.default_backend',
    # Outros
    'requests',
    'json',
    'uuid',
    'threading',
    'webbrowser',
    'limits',
    'limits.storage',
    'limits.strategies',
]

a = Analysis(
    ['app.py'],
    pathex=['.'],
    binaries=[],
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[
        'tkinter',
        'matplotlib',
        'numpy',
        'pandas',
        'scipy',
        'PIL',
        'cv2',
        'test',
        'unittest',
        '_pytest',
    ],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.zipfiles,
    a.datas,
    [],
    name='tracker',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,          # sem janela de console (windowed)
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon='static/favicon.ico',   # ícone do .exe
    version_file=None,
)
