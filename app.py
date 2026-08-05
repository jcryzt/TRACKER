from flask import Flask, jsonify, request, render_template, send_file as sf, redirect, g
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address
import json, uuid, os, sys, subprocess, threading, webbrowser, time, logging, glob, re as _re2
from datetime import datetime, timezone, timedelta

# ── PyInstaller compatibility ─────────────────────────────────────────────────
def _base_dir():
    """Diretório onde ficam os dados (config.py, tracker_data.json, seeds/).
    Quando frozen (.exe): diretório do executável.
    Quando script: diretório do app.py."""
    if getattr(sys, 'frozen', False):
        return os.path.dirname(sys.executable)
    return os.path.dirname(os.path.abspath(__file__))

def _resource_dir():
    """Diretório onde ficam os recursos empacotados (templates/, static/).
    Quando frozen: sys._MEIPASS (pasta temporária do PyInstaller).
    Quando script: diretório do app.py."""
    if getattr(sys, 'frozen', False):
        return sys._MEIPASS
    return os.path.dirname(os.path.abspath(__file__))

# Garante que config.py ao lado do .exe seja importável
_bd = _base_dir()
if _bd not in sys.path:
    sys.path.insert(0, _bd)

# ── Logging: arquivo ao lado do exe (sem console quando frozen) ───────────────
_log_file = os.path.join(_bd, 'tracker.log')
_handlers = [logging.FileHandler(_log_file, encoding='utf-8')]
if not getattr(sys, 'frozen', False):
    _handlers.append(logging.StreamHandler())
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s — %(message)s",
    handlers=_handlers,
)

def _fatal(msg: str):
    """Exibe mensagem de erro visível mesmo sem console e encerra."""
    logging.critical(msg)
    try:
        import ctypes
        ctypes.windll.user32.MessageBoxW(0, msg, "Tracker — Erro Fatal", 0x10)
    except Exception:
        pass
    sys.exit(1)

try:
    from config import (
        AAD_CLIENT_ID as _AAD_CLIENT_ID,
        AAD_AUTHORITY as _AAD_AUTHORITY,
        SCOPES        as _SCOPES,
        SP_HOST, SP_SITE, SP_FOLDER, SP_SEEDS,
        PORT, HOST,
    )
    try:
        from config import ONEDRIVE_PATH as _ONEDRIVE_PATH
    except ImportError:
        _ONEDRIVE_PATH = ''  # config antigo sem ONEDRIVE_PATH
except ImportError:
    _fatal(
        "config.py não encontrado.\n\n"
        "Copie config.example.py → config.py e preencha os valores.\n\n"
        f"Caminho esperado:\n{os.path.join(_bd, 'config.py')}"
    )
except Exception as e:
    _fatal(f"Erro ao carregar config.py:\n{e}")

app = Flask(__name__,
    template_folder=os.path.join(_resource_dir(), 'templates'),
    static_folder=os.path.join(_resource_dir(), 'static'),
)
limiter = Limiter(
    key_func=get_remote_address,
    app=app,
    default_limits=[],
    storage_uri="memory://",
)

BASE_DIR  = _base_dir()
DATA_FILE     = os.path.join(BASE_DIR, 'tracker_data.json')  # legado / fallback

# ── JSON error handler global — evita HTML 500 que quebra r.json() no frontend ──
@app.errorhandler(Exception)
def handle_exception(e):
    import traceback
    tb = traceback.format_exc()
    logging.error(f'Unhandled exception: {e}\n{tb}')
    code = getattr(e, 'code', 500)
    if not isinstance(code, int):
        code = 500
    return jsonify({'error': str(e), 'traceback': tb[:600]}), code

def _get_data_file(email: str | None = None) -> str:
    """Retorna o caminho do arquivo de dados nomeado pelo usuário.
    ex: tracker_john_data.json  (primeiro nome, minúsculo, só alfanúmerico)
    Fallback: tracker_data.json legado."""
    if email:
        seed = _load_usr_seed(email)
        user_name = seed.get('_meta', {}).get('user_name', '')
        first = ''
        if user_name:
            first = _re2.sub(r'[^a-z0-9]', '', user_name.split()[0].lower())
        if not first:
            # extrai do email: john.silva@... → john
            first = _re2.sub(r'[^a-z0-9]', '', email.split('@')[0].split('.')[0].lower())
        if first:
            return os.path.join(BASE_DIR, f'tracker_{first}_data.json')
    return DATA_FILE
SEED_DIR      = os.path.join(BASE_DIR, 'seeds')
SP_CONFIG_FILE = os.path.join(BASE_DIR, 'sp_config.json')
os.makedirs(SEED_DIR, exist_ok=True)

TRACKER_CONFIG_FILE = os.path.join(BASE_DIR, 'tracker_config.json')
_CONFIG_PASSPHRASE  = b'TrackerV3_AZZAS2154_Config_2026'
_CONFIG_SALT        = b'tracker_cfg_salt_v1'
_tracker_cfg_cache  = {'cfg': None, 'ts': 0.0}
CONFIG_CACHE_TTL    = 60.0

def _get_fernet():
    """Retorna instância Fernet com chave derivada do passphrase fixo."""
    try:
        from cryptography.fernet import Fernet
        from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
        from cryptography.hazmat.primitives import hashes
        import base64 as _b64
        kdf = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32,
                         salt=_CONFIG_SALT, iterations=100_000)
        key = _b64.urlsafe_b64encode(kdf.derive(_CONFIG_PASSPHRASE))
        return Fernet(key)
    except ImportError:
        return None

def _encrypt_cfg(data: dict) -> dict:
    raw = json.dumps(data, ensure_ascii=False).encode('utf-8')
    f = _get_fernet()
    if f:
        return {'_v': 1, '_enc': 'fernet', '_data': f.encrypt(raw).decode('ascii')}
    import base64 as _b64, zlib
    return {'_v': 1, '_enc': 'b64z', '_data': _b64.b64encode(zlib.compress(raw)).decode('ascii')}

def _decrypt_cfg(enc: dict) -> dict:
    import base64 as _b64
    raw_str = enc.get('_data', '')
    method  = enc.get('_enc', '')
    if method == 'fernet':
        f = _get_fernet()
        if not f: raise ValueError('cryptography não instalado — não foi possível descriptografar')
        raw = f.decrypt(raw_str.encode('ascii'))
    elif method == 'b64z':
        import zlib
        raw = zlib.decompress(_b64.b64decode(raw_str))
    else:
        raise ValueError(f'Método desconhecido: {method}')
    return json.loads(raw.decode('utf-8'))

def _load_tracker_config() -> dict:
    """Lê tracker_config.json — tenta local, depois OneDrive."""
    now_t = time.time()
    if _tracker_cfg_cache['cfg'] is not None and now_t - _tracker_cfg_cache['ts'] < CONFIG_CACHE_TTL:
        return _tracker_cfg_cache['cfg']
    candidates = [TRACKER_CONFIG_FILE]
    if ONEDRIVE_PATH:
        candidates.append(os.path.join(ONEDRIVE_PATH, 'tracker_config.json'))
    for fp in candidates:
        if os.path.exists(fp):
            try:
                with open(fp, 'r', encoding='utf-8') as f:
                    enc = json.load(f)
                cfg = _decrypt_cfg(enc) if '_enc' in enc else enc
                _tracker_cfg_cache['cfg'] = cfg
                _tracker_cfg_cache['ts'] = now_t
                return cfg
            except Exception as e:
                logging.warning(f'_load_tracker_config {fp}: {e}')
    return {'analysts': [], 'updated_at': ''}

def _save_tracker_config(cfg: dict):
    """Salva tracker_config.json criptografado localmente e no OneDrive."""
    cfg['updated_at'] = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    enc = _encrypt_cfg(cfg)
    for fp in [TRACKER_CONFIG_FILE] + (
        [os.path.join(ONEDRIVE_PATH, 'tracker_config.json')] if ONEDRIVE_PATH else []
    ):
        try:
            with open(fp, 'w', encoding='utf-8') as f:
                json.dump(enc, f, ensure_ascii=False, indent=2)
        except Exception as e:
            logging.warning(f'_save_tracker_config {fp}: {e}')
    _tracker_cfg_cache['cfg'] = cfg
    _tracker_cfg_cache['ts'] = time.time()

def _get_role_from_config(email: str) -> str:
    """Retorna role do analista: config → users da data → fallback 'membro'."""
    email_lc = (email or '').lower()
    for a in _load_tracker_config().get('analysts', []):
        if (a.get('email') or '').lower() == email_lc:
            return a.get('role', 'membro')
    # fallback: users no cache de dados
    try:
        d = _data_cache or {}
        for u in d.get('users', []):
            if (u.get('email') or '').lower() == email_lc:
                return u.get('role', 'membro')
    except Exception:
        pass
    return 'membro'


# ── MULTI-SEED: seed individual por analista ──────────────────────────────────
USR_PREFIX   = 'USR_'          # seeds/USR_{safe_email}.json
ADMIN_EMAIL  = os.environ.get('TRACKER_ADMIN_EMAIL', '').strip().lower()

def _safe_email(email: str) -> str:
    """john.silva@azzas.com → john_silva_azzas_com"""
    return _re2.sub(r'[^a-z0-9]', '_', email.strip().lower())

def _usr_path(email: str) -> str:
    return os.path.join(SEED_DIR, f"{USR_PREFIX}{_safe_email(email)}.json")

def _load_usr_seed(email: str) -> dict:
    p = _usr_path(email)
    if not os.path.exists(p):
        return {}
    try:
        with open(p, 'r', encoding='utf-8') as f:
            return json.load(f)
    except Exception as e:
        logging.warning(f'_load_usr_seed {p}: {e}')
        return {}

def _save_usr_seed(email: str, seed: dict):
    p = _usr_path(email)
    try:
        with open(p, 'w', encoding='utf-8') as f:
            json.dump(seed, f, ensure_ascii=False, indent=2)
    except Exception as e:
        logging.error(f'_save_usr_seed {p}: {e}')

def _list_usr_seeds() -> list:
    """Retorna lista de (email_safe, seed_dict) para todos os USR_*.json."""
    pattern = os.path.join(SEED_DIR, f'{USR_PREFIX}*.json')
    result = []
    for p in glob.glob(pattern):
        try:
            with open(p, 'r', encoding='utf-8') as f:
                seed = json.load(f)
            result.append(seed)
        except Exception as e:
            logging.warning(f'_list_usr_seeds {p}: {e}')
    return result

def _merge_usr_seeds() -> dict:
    """Faz merge de todos os USR_*.json em um dataset unificado."""
    merged = _default_data()
    for seed in _list_usr_seeds():
        meta = seed.get('_meta', {})
        uid  = meta.get('user_id', '')
        if uid:
            user_entry = {
                'id':        uid,
                'name':      meta.get('user_name', ''),
                'email':     meta.get('user_email', ''),
                'role':      meta.get('role', 'membro'),
                'initials':  meta.get('initials', '?'),
                'last_seen': meta.get('last_seen', ''),
            }
            # Evita duplicatas
            if not any(u['id'] == uid for u in merged['users']):
                merged['users'].append(user_entry)
        for key in ['projects','items','flowcharts','versions','mapa','contacts','calendario']:
            merged[key].extend(seed.get(key, []))
    return merged

def _split_and_save_usr(data: dict, current_email: str | None = None):
    """
    Divide o dataset por owner_email e salva cada arquivo USR.
    Projetos sem owner vão para current_email (se fornecido).
    """
    # Mapa project_id → owner_email
    proj_owner: dict[str, str] = {}
    for p in data.get('projects', []):
        owner = p.get('owner_email') or current_email or ''
        proj_owner[p['id']] = owner

    # Agrupa dados por owner_email
    buckets: dict[str, dict] = {}
    def _bucket(email):
        if email not in buckets:
            buckets[email] = {k: [] for k in ['projects','items','flowcharts','versions','mapa','contacts','calendario']}
        return buckets[email]

    for p in data.get('projects', []):
        owner = p.get('owner_email') or current_email or ''
        p = {**p, 'owner_email': owner}
        _bucket(owner)['projects'].append(p)

    for key in ['items','flowcharts','versions','mapa']:
        for obj in data.get(key, []):
            pid = obj.get('project_id', '')
            owner = proj_owner.get(pid, current_email or '')
            _bucket(owner)[key].append(obj)

    for key in ['contacts','calendario']:
        owner = current_email or ''
        if owner:
            _bucket(owner)[key].extend(data.get(key, []))

    # Salva cada bucket no USR seed correspondente
    for email, bucket in buckets.items():
        if not email:
            continue
        seed = _load_usr_seed(email)
        for key in bucket:
            seed[key] = bucket[key]
        # Preserva _meta existente
        if '_meta' not in seed:
            seed['_meta'] = {'user_email': email, 'role': 'membro'}
        _save_usr_seed(email, seed)

def _has_any_usr_seed() -> bool:
    return bool(glob.glob(os.path.join(SEED_DIR, f'{USR_PREFIX}*.json')))

def _first_user_role() -> str:
    """Retorna 'admin' se nenhum USR seed existe ainda, senão 'membro'."""
    return 'admin' if not _has_any_usr_seed() else 'membro'

def _get_usr_role(email: str) -> str:
    seed = _load_usr_seed(email)
    return seed.get('_meta', {}).get('role', 'membro')

def _set_usr_role(target_email: str, role: str):
    seed = _load_usr_seed(target_email)
    seed.setdefault('_meta', {})['role'] = role
    _save_usr_seed(target_email, seed)

# g.user_email é thread-safe via flask.g (set em before_request)



# Carrega caminho OneDrive: config.py tem prioridade; sp_config.json é fallback/override
def _load_onedrive_path():
    """Retorna ONEDRIVE_PATH: config.py → sp_config.json → ''"""
    base = _ONEDRIVE_PATH.strip() if _ONEDRIVE_PATH else ''
    if base and os.path.isdir(base):
        return base  # config.py está correto, usa ele
    # Tenta sp_config.json (configurado pelo usuário via modal)
    if os.path.exists(SP_CONFIG_FILE):
        try:
            with open(SP_CONFIG_FILE, 'r', encoding='utf-8') as f:
                d = json.load(f)
            p = (d.get('onedrive_path') or '').strip()
            if p and os.path.isdir(p):
                return p
        except Exception:
            pass
    return base  # pode ser vazio se nada funcionar

ONEDRIVE_PATH = _load_onedrive_path()

# ── CONSTANTS ─────────────────────────────────────────────────────────────────
GRAPH     = 'https://graph.microsoft.com/v1.0'
# _AAD_CLIENT_ID, _AAD_AUTHORITY, _SCOPES, SP_HOST, SP_SITE, SP_FOLDER, SP_SEEDS, PORT, HOST
# are all loaded from config.py above

MESES_PT         = ['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ']
STATUS_PENDENTES   = ['backlog','andamento','revisao']
STATUS_FINALIZADOS = ['concluido']
STATUS_OUTROS      = ['descartado']

def now(): return datetime.now().strftime('%d/%m/%Y')
def seed_name_auto(especialista=None):
    d = datetime.now()
    mes = MESES_PT[d.month-1]
    ano = str(d.year)[2:]
    if especialista:
        import re as _re
        safe = _re.sub(r'[^A-Z0-9]', '_', especialista.strip().upper())
        safe = _re.sub(r'_+', '_', safe).strip('_')
        return f"SEED_{safe}_{mes}_{ano}"
    return f"SEED_{mes}_{ano}"

def _parse_especialista(filename):
    """SEED_JOAO_JUL.26.json -> 'JOAO' | SEED_JUL.26.json -> None"""
    import re as _re
    name = filename.replace('.json', '')
    parts = name.split('_')
    # formato: SEED_{ESP}_{MES}.{ANO}  — pelo menos 3 partes
    if len(parts) >= 3 and parts[0] == 'SEED':
        # ultima parte deve ser MES.ANO (ex: JUL.26)
        if _re.match(r'^[A-Z]{3}[._]\d{2}$', parts[-1]):
            return '_'.join(parts[1:-1])
    return None

# ── DPAPI — copiado do Torre Web ──────────────────────────────────────────────
import ctypes, ctypes.wintypes as _wintypes

class _DataBlob(ctypes.Structure):
    _fields_ = [("cbData", _wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]

def _dpapi_encrypt(dados: bytes):
    try:
        buf   = ctypes.create_string_buffer(dados)
        b_in  = _DataBlob(len(dados), buf); b_out = _DataBlob()
        ok = ctypes.windll.crypt32.CryptProtectData(
            ctypes.byref(b_in), None, None, None, None, 0, ctypes.byref(b_out))
        if ok:
            enc = bytes(ctypes.string_at(b_out.pbData, b_out.cbData))
            ctypes.windll.kernel32.LocalFree(b_out.pbData)
            return enc
    except Exception as e:
        logging.warning("DPAPI encrypt falhou: %s", e)
    return None

def _dpapi_decrypt(enc: bytes):
    try:
        buf   = ctypes.create_string_buffer(enc)
        b_in  = _DataBlob(len(enc), buf); b_out = _DataBlob()
        ok = ctypes.windll.crypt32.CryptUnprotectData(
            ctypes.byref(b_in), None, None, None, None, 0, ctypes.byref(b_out))
        if ok:
            dados = bytes(ctypes.string_at(b_out.pbData, b_out.cbData))
            ctypes.windll.kernel32.LocalFree(b_out.pbData)
            return dados
    except Exception as e:
        logging.warning("DPAPI decrypt falhou: %s", e)
    return None

# ── MSAL — copiado do Torre Web ───────────────────────────────────────────────
_TOKEN_CACHE_PATH = os.path.join(BASE_DIR, '.sp_token_cache.bin')
_msal_pca   = None   # instância reutilizável
_msal_cache = None   # cache em memória (não relê disco a cada chamada)

def _get_msal_app():
    global _msal_pca, _msal_cache
    import msal
    if _msal_pca is not None:
        return _msal_pca, _msal_cache   # reutiliza instância em memória
    cache = msal.SerializableTokenCache()
    if os.path.exists(_TOKEN_CACHE_PATH):
        try:
            with open(_TOKEN_CACHE_PATH, 'rb') as f: raw = f.read()
            dec = _dpapi_decrypt(raw)
            if dec:
                cache.deserialize(dec.decode('utf-8'))
                logging.info("Token cache carregado (DPAPI)")
            else:
                cache.deserialize(raw.decode('utf-8'))
                logging.info("Token cache carregado (texto plano)")
        except Exception as e:
            logging.warning("Erro ao ler token cache: %s", e)
    _msal_pca   = msal.PublicClientApplication(_AAD_CLIENT_ID, authority=_AAD_AUTHORITY, token_cache=cache)
    _msal_cache = cache
    return _msal_pca, _msal_cache

def _salvar_cache(cache):
    try:
        if cache and cache.has_state_changed:
            dados = cache.serialize().encode('utf-8')
            enc   = _dpapi_encrypt(dados)
            with open(_TOKEN_CACHE_PATH, 'wb') as f:
                f.write(enc if enc else dados)
            logging.info("Token cache salvo")
    except Exception as e:
        logging.warning("Não foi possível salvar token cache: %s", e)

# ── AUTH STATUS — igual ao Torre Web ─────────────────────────────────────────
_sharepoint_status = {'ok': None, 'mensagem': '', 'device_code': None}
_auth_lock   = threading.Lock()   # impede múltiplos Device Flows simultâneos
_auth_running = False             # flag de controle

def _adquirir_token():
    """
    Tenta token silencioso do cache primeiro.
    Se não houver, inicia Device Flow e aguarda (bloqueante).
    Proteção contra múltiplas execuções simultâneas via _auth_lock.
    """
    global _auth_running
    with _auth_lock:
        if _auth_running:
            # já tem um fluxo em andamento — esta thread vai aguardar
            already_running = True
        else:
            _auth_running = True
            already_running = False

    # Se outra thread já estava autenticando, espera o resultado
    if already_running:
        logging.info("_adquirir_token: já em execução, aguardando...")
        for _ in range(60):
            if _sharepoint_status.get('device_code') or _sharepoint_status.get('ok'):
                return
            time.sleep(0.5)
        return

    try:
        pca, cache = _get_msal_app()

        # Tenta silencioso do cache primeiro
        contas = pca.get_accounts()
        if contas:
            result = pca.acquire_token_silent(_SCOPES, account=contas[0])
            if result and 'access_token' in result:
                _salvar_cache(cache)
                _sharepoint_status['ok'] = True
                _sharepoint_status['mensagem'] = '✓ Autenticado!'
                logging.info("Token obtido do cache silencioso")
                return result['access_token']

        # Device Flow
        flow = pca.initiate_device_flow(scopes=_SCOPES)
        if 'user_code' not in flow:
            logging.error("Falha ao iniciar Device Flow: %s", flow)
            _sharepoint_status['ok'] = False
            _sharepoint_status['mensagem'] = flow.get('error_description', 'Erro no Device Flow')
            return None

        _sharepoint_status['device_code'] = {
            'user_code':  flow['user_code'],
            'verify_url': flow.get('verification_uri', 'https://microsoft.com/devicelogin'),
        }
        _sharepoint_status['ok'] = None
        _sharepoint_status['mensagem'] = 'Aguardando autenticação...'
        logging.info("Device Flow iniciado. Código: %s", flow['user_code'])
        # NÃO abre nova aba aqui — o browser já está em /auth via redirect de /

        # Aguarda (bloqueante)
        result = pca.acquire_token_by_device_flow(flow)
        _sharepoint_status['device_code'] = None

        if 'access_token' in result:
            _salvar_cache(cache)
            _sharepoint_status['ok'] = True
            _sharepoint_status['mensagem'] = '✓ Autenticado!'
            return result['access_token']

        logging.error("Device Flow falhou: %s", result.get('error_description'))
        _sharepoint_status['ok'] = False
        _sharepoint_status['mensagem'] = result.get('error_description', 'Falha na autenticação')
        return None
    finally:
        _auth_running = False

def _get_token():
    """Token silencioso apenas (para middleware de API). Não bloqueia."""
    try:
        pca, cache = _get_msal_app()
        contas = pca.get_accounts()
        if contas:
            result = pca.acquire_token_silent(_SCOPES, account=contas[0])
            if result and 'access_token' in result:
                _salvar_cache(cache)
                return result['access_token'], None
        return None, 'not_authenticated'
    except Exception as e:
        return None, str(e)

# ── USER CACHE ────────────────────────────────────────────────────────────────
_user_cache = {'user': None, 'ts': 0.0}
USER_CACHE_TTL = 300

def _decode_jwt_claims(token):
    """Decodifica o payload JWT sem validar assinatura (claims públicos)."""
    import base64 as _b64, json as _j
    try:
        payload = token.split('.')[1]
        payload += '=' * (4 - len(payload) % 4)
        return _j.loads(_b64.urlsafe_b64decode(payload))
    except Exception:
        return {}

def _get_current_user(token):
    """Extrai identidade do usuário direto do token JWT — sem chamar Graph /me."""
    now_t = time.time()
    if _user_cache['user'] and now_t - _user_cache['ts'] < USER_CACHE_TTL:
        return _user_cache['user']
    if not token:
        return None
    try:
        claims = _decode_jwt_claims(token)
        uid    = claims.get('oid') or claims.get('sub', '')
        name   = claims.get('name') or claims.get('given_name', '')
        email  = claims.get('upn') or claims.get('preferred_username', '') or claims.get('email', '')
        if not uid:
            return None
        user = {
            'id':       uid,
            'name':     name,
            'email':    email,
            'initials': ''.join(w[0].upper() for w in name.split()[:2]) or '?',
        }
        _user_cache['user'] = user
        _user_cache['ts']   = now_t
        return user
    except Exception:
        return None

def _clear_user_cache():
    global _msal_pca, _msal_cache
    _user_cache['user'] = None
    _user_cache['ts']   = 0.0
    _msal_pca   = None   # força releitura do disco no próximo login
    _msal_cache = None

# ── SHAREPOINT HELPERS ────────────────────────────────────────────────────────
from urllib.parse import quote as _urlquote

_sp_site_id_cache = None

def _get_site_id(token):
    """Resolve o site_id uma vez e cacheia. Evita o bug 'root: segment not found'."""
    global _sp_site_id_cache
    if _sp_site_id_cache:
        return _sp_site_id_cache
    import requests as rq
    url = f"{GRAPH}/sites/{SP_HOST}:/sites/{SP_SITE}"
    try:
        r = rq.get(url, headers={'Authorization': f'Bearer {token}'}, timeout=20)
        if r.status_code == 200:
            _sp_site_id_cache = r.json()['id']
            logging.info(f'SP site_id resolvido: {_sp_site_id_cache}')
            return _sp_site_id_cache
        logging.error(f'_get_site_id → HTTP {r.status_code}: {r.text[:300]}')
        return None
    except Exception as e:
        logging.error(f'_get_site_id exception: {e}')
        return None

def _sp_file_url(site_id, rel_path):
    path = _urlquote(f"{SP_FOLDER}/{rel_path}".strip('/'), safe='/')
    return f"{GRAPH}/sites/{site_id}/drive/root:/{path}:/content"

def _sp_folder_url(site_id, folder_rel):
    path = _urlquote(f"{SP_FOLDER}/{folder_rel}".strip('/'), safe='/')
    return f"{GRAPH}/sites/{site_id}/drive/root:/{path}:/children"

def sp_get_json(rel_path):
    import requests as rq
    token, err = _get_token()
    if not token: return None, err
    site_id = _get_site_id(token)
    if not site_id: return None, 'site_id não resolvido'
    try:
        url = _sp_file_url(site_id, rel_path)
        r = rq.get(url, headers={'Authorization': f'Bearer {token}'}, timeout=20)
        if r.status_code == 200: return r.json(), None
        if r.status_code == 404: return None, 'not_found'
        logging.warning(f'sp_get_json {rel_path} → HTTP {r.status_code}: {r.text[:300]}')
        return None, f'HTTP {r.status_code}'
    except Exception as e:
        logging.error(f'sp_get_json {rel_path} exception: {e}')
        return None, str(e)

def sp_put_json(rel_path, data):
    import requests as rq
    token, err = _get_token()
    if not token: return False, err
    site_id = _get_site_id(token)
    if not site_id: return False, 'site_id não resolvido'
    try:
        body = json.dumps(data, ensure_ascii=False, indent=2).encode('utf-8')
        r = rq.put(_sp_file_url(site_id, rel_path),
                   headers={'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'},
                   data=body, timeout=30)
        if r.status_code not in (200, 201):
            logging.warning(f'sp_put_json {rel_path} → HTTP {r.status_code}: {r.text[:300]}')
        return r.status_code in (200, 201), f'HTTP {r.status_code}'
    except Exception as e:
        logging.error(f'sp_put_json {rel_path} exception: {e}')
        return False, str(e)

def sp_list_files(folder_rel):
    import requests as rq
    token, err = _get_token()
    if not token: return [], err
    site_id = _get_site_id(token)
    if not site_id: return [], 'site_id não resolvido'
    try:
        r = rq.get(_sp_folder_url(site_id, folder_rel), headers={'Authorization': f'Bearer {token}'}, timeout=15)
        if r.status_code == 200: return r.json().get('value', []), None
        if r.status_code == 404: return [], None
        logging.warning(f'sp_list_files {folder_rel} → HTTP {r.status_code}: {r.text[:300]}')
        return [], f'HTTP {r.status_code}'
    except Exception as e:
        logging.error(f'sp_list_files {folder_rel} exception: {e}')
        return [], str(e)

# ── DATA CACHE ────────────────────────────────────────────────────────────────
_data_cache = None
_cache_ts   = 0.0
CACHE_TTL   = 15
_data_lock  = threading.Lock()

def _default_data():
    return {"projects":[],"items":[],"flowcharts":[],"versions":[],"mapa":[],"users":[],"contacts":[],"calendario":[],"recebimentos":[]}

def load_data():
    """Mergeia TODOS os tracker_*_data.json locais + USR seeds em um dataset unificado."""
    global _data_cache, _cache_ts
    now_t = time.time()
    with _data_lock:
        if _data_cache is not None and now_t - _cache_ts < CACHE_TTL:
            return json.loads(json.dumps(_data_cache))

        merged     = _default_data()
        seen_users = set()
        seen_ids   = {k: set() for k in ['projects','items','flowcharts','versions','mapa','contacts','calendario']}
        found_any  = False

        # 1. Todos os tracker_*_data.json na pasta local
        for fp in sorted(glob.glob(os.path.join(BASE_DIR, 'tracker_*_data.json'))):
            try:
                with open(fp, 'r', encoding='utf-8') as f:
                    d = json.load(f)
                found_any = True
                for k in ['projects','items','flowcharts','versions','mapa','contacts','calendario']:
                    for obj in d.get(k, []):
                        oid = obj.get('id')
                        if oid and oid not in seen_ids[k]:
                            merged[k].append(obj)
                            seen_ids[k].add(oid)
                for u in d.get('users', []):
                    if u.get('id') and u['id'] not in seen_users:
                        merged['users'].append(u)
                        seen_users.add(u['id'])
                logging.debug(f'load_data merged: {os.path.basename(fp)}')
            except Exception as e:
                logging.warning(f'load_data merge {fp}: {e}')

        # 2. USR seeds — enriquece users com last_seen atualizado e adiciona novos
        for seed in _list_usr_seeds():
            meta = seed.get('_meta', {})
            uid  = meta.get('user_id', '')
            if not uid: continue
            if uid not in seen_users:
                merged['users'].append({
                    'id':        uid,
                    'name':      meta.get('user_name', ''),
                    'email':     meta.get('user_email', ''),
                    'role':      meta.get('role', 'membro'),
                    'initials':  meta.get('initials', '?'),
                    'last_seen': meta.get('last_seen', ''),
                })
                seen_users.add(uid)
            else:
                for u in merged['users']:
                    if u['id'] == uid:
                        ls = meta.get('last_seen', '')
                        if ls: u['last_seen'] = ls
                        u['role'] = meta.get('role', u.get('role', 'membro'))
                        break
            found_any = True

        # 3. Fallback legado tracker_data.json
        if not found_any and os.path.exists(DATA_FILE):
            try:
                with open(DATA_FILE, 'r', encoding='utf-8') as f:
                    merged = json.load(f)
            except Exception:
                pass

        for k in _default_data(): merged.setdefault(k, [])
        _data_cache = merged; _cache_ts = now_t
    return json.loads(json.dumps(merged))

def save_data(data):
    """Salva dados no cache e no arquivo nomeado do usuário (tracker_{name}_data.json).
    USR seeds são atualizados apenas via /api/seed/sync (manual)."""
    global _data_cache, _cache_ts
    data['_modified_at'] = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    with _data_lock:
        _data_cache = json.loads(json.dumps(data))
        _cache_ts = time.time()
    target = _get_data_file(g.get('user_email'))
    try:
        with open(target, 'w', encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
    except Exception as e:
        logging.error(f'save_data falhou ({target}): {e}')

def _reload_cache_from_disk():
    """Força releitura do arquivo local para o cache (após download do SP)."""
    global _data_cache, _cache_ts
    target = _get_data_file(g.get('user_email'))
    try:
        with open(target, 'r', encoding='utf-8') as f:
            data = json.load(f)
        for k in _default_data(): data.setdefault(k, [])
        with _data_lock:
            _data_cache = data; _cache_ts = time.time()
        return True
    except Exception as e:
        logging.error(f'_reload_cache_from_disk: {e}')
        return False

# ── OPTIMISTIC LOCKING HELPERS ───────────────────────────────────────────────


# ── ONEDRIVE LOCAL HELPERS ────────────────────────────────────────────────────
def _od_available():
    """Retorna True se ONEDRIVE_PATH está configurado e a pasta existe."""
    return bool(ONEDRIVE_PATH and os.path.isdir(ONEDRIVE_PATH))

def od_read_json(rel_path):
    """Lê JSON do caminho local do OneDrive. rel_path relativo a ONEDRIVE_PATH."""
    if not _od_available(): return None, 'OneDrive não configurado'
    fp = os.path.join(ONEDRIVE_PATH, rel_path)
    if not os.path.exists(fp): return None, 'not_found'
    try:
        with open(fp, 'r', encoding='utf-8') as f:
            return json.load(f), None
    except Exception as e:
        logging.error(f'od_read_json {rel_path}: {e}')
        return None, str(e)

def od_write_json(rel_path, data):
    """Escreve JSON no caminho local do OneDrive. Cria subpastas se necessário."""
    if not _od_available(): return False, 'OneDrive não configurado'
    fp = os.path.join(ONEDRIVE_PATH, rel_path)
    os.makedirs(os.path.dirname(fp), exist_ok=True)
    try:
        with open(fp, 'w', encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        logging.info(f'od_write_json: {fp}')
        return True, fp
    except Exception as e:
        logging.error(f'od_write_json {rel_path}: {e}')
        return False, str(e)

def od_list_files(subfolder='seeds'):
    """Lista arquivos .json na subpasta do OneDrive."""
    if not _od_available(): return []
    folder = os.path.join(ONEDRIVE_PATH, subfolder)
    if not os.path.isdir(folder): return []
    return [f for f in os.listdir(folder) if f.endswith('.json')]

# ── AUTH MIDDLEWARE ───────────────────────────────────────────────────────────
_PUBLIC_API = {'/api/auth/status', '/api/auth/logout'}

@app.before_request
def require_auth():
    if request.path.startswith('/api/') and request.path not in _PUBLIC_API:
        token, _ = _get_token()
        if not token:
            return jsonify({'error': 'Não autenticado', 'code': 'UNAUTHENTICATED'}), 401
        # Captura email do usuário em flask.g (thread-local — sem race condition)
        try:
            u = _get_current_user(token)
            g.user_email = (u.get('email') or '').lower() if u else None
        except Exception:
            g.user_email = None

_ROLES = ('admin', 'lider', 'membro')

def _get_user_role(user_id, data=None):
    """Retorna o papel do usuário no banco ('admin'|'lider'|'membro')."""
    if data is None: data = load_data()
    db_u = next((u for u in data['users'] if u['id'] == user_id), None)
    return db_u.get('role', 'membro') if db_u else 'membro'

def _admin_required():
    token, _ = _get_token()
    user = _get_current_user(token) if token else None
    if not user: return None, (jsonify({'error': 'Não autenticado'}), 401)
    data = load_data()
    if _get_user_role(user['id'], data) != 'admin':
        return None, (jsonify({'error': 'Apenas admins podem realizar esta ação'}), 403)
    return data, None

def _lider_or_admin_required():
    """Exige papel lider ou admin."""
    token, _ = _get_token()
    user = _get_current_user(token) if token else None
    if not user: return None, (jsonify({'error': 'Não autenticado'}), 401)
    data = load_data()
    if _get_user_role(user['id'], data) not in ('admin', 'lider'):
        return None, (jsonify({'error': 'Apenas líderes e admins podem realizar esta ação'}), 403)
    return data, None

# ── ROTAS PRINCIPAIS ──────────────────────────────────────────────────────────
@app.route('/')
def index():
    token, _ = _get_token()
    if not token:
        # Só inicia thread se não tiver uma rodando
        if not _auth_running:
            threading.Thread(target=_adquirir_token, daemon=True).start()
        # Aguarda brevemente o cache silencioso resolver (ex: token ainda válido)
        for _ in range(4):
            time.sleep(0.3)
            token, _ = _get_token()
            if token:
                return render_template('index.html')
        return redirect('/auth')
    return render_template('index.html')

# ── AUTH — igual ao Torre Web ─────────────────────────────────────────────────
@app.route('/auth')
@limiter.limit("10 per minute")
def auth_page():
    """Mostra o device code."""
    dc = _sharepoint_status.get('device_code')
    if not dc:
        # Só inicia thread se não tiver uma rodando
        if not _auth_running:
            threading.Thread(target=_adquirir_token, daemon=True).start()
        # Aguarda device_code aparecer (máx 3s)
        for _ in range(6):
            time.sleep(0.5)
            dc = _sharepoint_status.get('device_code')
            if dc:
                break
    if dc:
        return render_template('auth.html', device_code={
            'user_code':        dc['user_code'],
            'verification_uri': dc.get('verify_url', 'https://microsoft.com/devicelogin'),
        })
    # Se não tem device_code ainda (ex: erro), mostra placeholder
    return render_template('auth.html', device_code={
        'user_code': '------', 'verification_uri': 'https://microsoft.com/devicelogin'
    })

@app.route('/sharepoint-status')
def sharepoint_status():
    """Polling da /auth — igual ao Torre Web."""
    return jsonify({
        'ok':       _sharepoint_status.get('ok'),
        'mensagem': _sharepoint_status.get('mensagem', ''),
    })

# ── AUTH API ──────────────────────────────────────────────────────────────────
@app.route('/api/auth/status')
def auth_status():
    token, _ = _get_token()
    if token:
        user = _get_current_user(token)
        if user:
            try:
                data = load_data()
                db_u = next((u for u in data['users'] if u['id'] == user['id']), None)
                user['role'] = db_u.get('role', 'membro') if db_u else 'membro'
            except Exception: pass
        return jsonify({'connected': True, 'user': user})
    return jsonify({'connected': False})

@app.route('/api/auth/logout', methods=['POST'])
def auth_logout():
    _clear_user_cache()
    if os.path.exists(_TOKEN_CACHE_PATH): os.remove(_TOKEN_CACHE_PATH)
    _sharepoint_status['ok'] = None
    _sharepoint_status['device_code'] = None
    return jsonify({'ok': True})

# ── USERS ─────────────────────────────────────────────────────────────────────
@app.route('/api/me')
def get_me():
    token, _ = _get_token()
    user = _get_current_user(token) if token else None
    if not user: return jsonify({'error': 'Não foi possível obter usuário'}), 500
    data = load_data()
    db_u = next((u for u in data['users'] if u['id'] == user['id']), None)
    import datetime as _dt
    now_iso = _dt.datetime.utcnow().strftime('%Y-%m-%dT%H:%M:%SZ')
    email = (user.get('email') or '').lower()
    # Cria ou atualiza o USR seed do usuário
    usr_seed = _load_usr_seed(email)
    meta = usr_seed.get('_meta', {})
    # Determina role: env var de bootstrap > seed existente > primeiro user = admin
    if ADMIN_EMAIL and email == ADMIN_EMAIL:
        role = 'admin'
    elif meta.get('role'):
        role = meta['role']
    else:
        role = _first_user_role()
    meta.update({
        'user_id':    user['id'],
        'user_name':  user.get('name', ''),
        'user_email': email,
        'role':       role,
        'initials':   user.get('initials', '?'),
        'last_seen':  now_iso,
    })
    usr_seed['_meta'] = meta
    for k in ['projects','items','flowcharts','versions','mapa','contacts','calendario']:
        usr_seed.setdefault(k, [])
    _save_usr_seed(email, usr_seed)
    # Invalida cache para forçar re-merge
    with _data_lock:
        global _cache_ts; _cache_ts = 0.0
    user['role'] = role
    user['last_seen'] = now_iso
    return jsonify(user)

@app.route('/api/users')
def get_users(): return jsonify(load_data().get('users', []))

@app.route('/api/users/<uid>/role', methods=['PUT'])
def set_user_role(uid):
    token, _ = _get_token()
    caller = _get_current_user(token) if token else None
    if not caller: return jsonify({'error': 'Não autenticado'}), 401
    data = load_data()
    caller_db = next((u for u in data['users'] if u['id'] == caller['id']), None)
    if not caller_db or caller_db.get('role') != 'admin':
        return jsonify({'error': 'Apenas admins podem alterar papéis'}), 403
    new_role = request.json.get('role')
    if new_role not in _ROLES: return jsonify({'error': 'Papel inválido'}), 400
    for u in data['users']:
        if u['id'] == uid:
            u['role'] = new_role
            # Atualiza USR seed do alvo
            target_email = (u.get('email') or '').lower()
            if target_email:
                _set_usr_role(target_email, new_role)
                global _cache_ts; _cache_ts = 0.0
            return jsonify(u)
    return jsonify({'error': 'Usuário não encontrado'}), 404

# ── CONTACTS ─────────────────────────────────────────────────────────────────
@app.route('/api/contacts', methods=['GET'])
def get_contacts():
    return jsonify(load_data().get('contacts', []))

@app.route('/api/contacts', methods=['POST'])
def add_contact():
    token, _ = _get_token()
    if not token: return jsonify({'error': 'Não autenticado'}), 401
    data = load_data()
    c = request.json or {}
    if not c.get('nome'): return jsonify({'error': 'Nome obrigatório'}), 400
    c['id']         = str(uuid.uuid4())
    c['created_at'] = now()
    data.setdefault('contacts', []).append(c)
    save_data(data)
    return jsonify(c), 201

@app.route('/api/contacts/<cid>', methods=['PUT'])
def update_contact(cid):
    token, _ = _get_token()
    if not token: return jsonify({'error': 'Não autenticado'}), 401
    data = load_data()
    for i, c in enumerate(data.get('contacts', [])):
        if c['id'] == cid:
            data['contacts'][i].update(request.json or {})
            save_data(data)
            return jsonify(data['contacts'][i])
    return jsonify({'error': 'not found'}), 404

@app.route('/api/contacts/<cid>', methods=['DELETE'])
def delete_contact(cid):
    data, err = _admin_required()
    if err: return err
    data['contacts'] = [c for c in data.get('contacts', []) if c['id'] != cid]
    save_data(data)
    return jsonify({'ok': True})

# ── CALENDÁRIO ───────────────────────────────────────────────────────────────
@app.route('/api/calendario', methods=['GET'])
def get_calendario():
    return jsonify(load_data().get('calendario', []))

@app.route('/api/calendario', methods=['POST'])
def add_cal():
    token, _ = _get_token()
    user = _get_current_user(token) if token else None
    if not user: return jsonify({'error': 'Não autenticado'}), 401
    data = load_data()
    c = request.json or {}
    if not c.get('nome'): return jsonify({'error': 'Nome obrigatório'}), 400
    c['id'] = str(uuid.uuid4())
    data.setdefault('calendario', []).append(c)
    save_data(data); return jsonify(c), 201

@app.route('/api/calendario/<cid>', methods=['PUT'])
def update_cal(cid):
    token, _ = _get_token()
    user = _get_current_user(token) if token else None
    if not user: return jsonify({'error': 'Não autenticado'}), 401
    data = load_data()
    for i, c in enumerate(data.get('calendario', [])):
        if c['id'] == cid:
            data['calendario'][i].update(request.json or {})
            save_data(data)
            return jsonify(data['calendario'][i])
    return jsonify({'error': 'Not found'}), 404

@app.route('/api/calendario/<cid>', methods=['DELETE'])
def delete_cal(cid):
    token, _ = _get_token()
    user = _get_current_user(token) if token else None
    if not user: return jsonify({'error': 'Não autenticado'}), 401
    data = load_data()
    data['calendario'] = [c for c in data.get('calendario', []) if c['id'] != cid]
    save_data(data)
    return jsonify({'ok': True})

# ── PROJECTS ──────────────────────────────────────────────────────────────────
@app.route('/api/projects', methods=['GET'])
def get_projects(): return jsonify(load_data()['projects'])

@app.route('/api/projects', methods=['POST'])
def add_project():
    token, _ = _get_token()
    user = _get_current_user(token) if token else None
    if not user: return jsonify({'error': 'Não autenticado'}), 401
    data = load_data()
    p = request.json or {}; p['id'] = str(uuid.uuid4()); p['created_at'] = now()
    p['owner_id']   = user['id']
    p['owner_name'] = user.get('name', '')
    p['owner_email'] = (user.get('email') or '').lower()
    data['projects'].append(p); save_data(data); return jsonify(p), 201

@app.route('/api/projects/<pid>', methods=['PUT'])
def update_project(pid):
    token, _ = _get_token()
    user = _get_current_user(token) if token else None
    if not user: return jsonify({'error': 'Não autenticado'}), 401
    data = load_data()
    role = _get_user_role(user['id'], data)
    is_privileged = role in ('admin', 'lider')
    for i, p in enumerate(data['projects']):
        if p['id'] == pid:
            if p.get('owner_id') and p['owner_id'] != user['id'] and not is_privileged:
                return jsonify({'error': 'Somente o dono ou lider/admin pode editar este projeto'}), 403
            data['projects'][i].update(request.json); save_data(data); return jsonify(data['projects'][i])
    return jsonify({'error': 'not found'}), 404

@app.route('/api/projects/<pid>', methods=['DELETE'])
def delete_project(pid):
    token, _ = _get_token()
    user = _get_current_user(token) if token else None
    if not user: return jsonify({'error': 'Não autenticado'}), 401
    data = load_data()
    role = _get_user_role(user['id'], data)
    is_privileged = role in ('admin', 'lider')
    proj = next((p for p in data['projects'] if p['id'] == pid), None)
    if not proj: return jsonify({'error': 'not found'}), 404
    if proj.get('owner_id') and proj['owner_id'] != user['id'] and not is_privileged:
        return jsonify({'error': 'Somente o dono ou lider/admin pode excluir este projeto'}), 403
    data['projects']   = [p for p in data['projects']   if p['id'] != pid]
    data['items']      = [i for i in data['items']      if i.get('project_id') != pid]
    data['flowcharts'] = [f for f in data['flowcharts'] if f.get('project_id') != pid]
    data['versions']   = [v for v in data['versions']   if v.get('project_id') != pid]
    data['mapa']       = [m for m in data['mapa']       if m.get('project_id') != pid]
    save_data(data); return jsonify({'ok': True})

# ── ITEMS ─────────────────────────────────────────────────────────────────────
@app.route('/api/items', methods=['GET'])
def get_items():
    data = load_data(); pid = request.args.get('project')
    return jsonify([i for i in data['items'] if i.get('project_id') == pid] if pid else data['items'])

@app.route('/api/items', methods=['POST'])
def add_item():
    token, _ = _get_token()
    user  = _get_current_user(token) if token else None
    data  = load_data()
    item  = request.json
    item['id']         = str(uuid.uuid4())
    item['created_at'] = now()
    # Registra proprietário do item
    if user:
        item['owner_id']   = user['id']
        item['owner_name'] = user.get('name', '')
    if item.get('assignee_id') and not item.get('assignee_name'):
        u = next((u for u in data['users'] if u['id'] == item['assignee_id']), None)
        if u: item['assignee_name'] = u.get('name','')
    data['items'].append(item); save_data(data); return jsonify(item), 201

@app.route('/api/items/<iid>', methods=['PUT'])
def update_item(iid):
    token, _ = _get_token()
    user  = _get_current_user(token) if token else None
    if not user: return jsonify({'error': 'Não autenticado'}), 401
    data  = load_data()
    role  = _get_user_role(user['id'], data)
    is_privileged = role in ('admin', 'lider')  # admin e lider editam qualquer item
    payload = request.json
    if payload.get('assignee_id') and not payload.get('assignee_name'):
        u = next((u for u in data['users'] if u['id'] == payload['assignee_id']), None)
        if u: payload['assignee_name'] = u.get('name','')
    for i, item in enumerate(data['items']):
        if item['id'] == iid:
            # Só dono, lider ou admin pode editar
            if item.get('owner_id') and item['owner_id'] != user['id'] and not is_privileged:
                return jsonify({'error': 'Você não tem permissão para editar este item'}), 403
            data['items'][i].update(payload); save_data(data); return jsonify(data['items'][i])
    return jsonify({'error': 'not found'}), 404

@app.route('/api/items/<iid>', methods=['DELETE'])
def delete_item(iid):
    token, _ = _get_token()
    user  = _get_current_user(token) if token else None
    if not user: return jsonify({'error': 'Não autenticado'}), 401
    data  = load_data()
    is_privileged = _get_user_role(user['id'], data) in ('admin', 'lider')
    item  = next((i for i in data['items'] if i['id'] == iid), None)
    if not item: return jsonify({'error': 'not found'}), 404
    if item.get('owner_id') and item['owner_id'] != user['id'] and not is_privileged:
        return jsonify({'error': 'Você não tem permissão para apagar este item'}), 403
    data['items'] = [i for i in data['items'] if i['id'] != iid]
    save_data(data); return jsonify({'ok': True})

# ── FLOWCHARTS ────────────────────────────────────────────────────────────────
@app.route('/api/flowcharts', methods=['GET'])
def get_flowcharts():
    data = load_data(); pid = request.args.get('project')
    return jsonify([f for f in data['flowcharts'] if f.get('project_id') == pid] if pid else data['flowcharts'])

@app.route('/api/flowcharts', methods=['POST'])
def add_flowchart():
    data = load_data()
    fc = request.json; fc['id'] = str(uuid.uuid4())
    data['flowcharts'].append(fc); save_data(data); return jsonify(fc), 201

@app.route('/api/flowcharts/<fid>', methods=['PUT'])
def update_flowchart(fid):
    data = load_data()
    for i, fc in enumerate(data['flowcharts']):
        if fc['id'] == fid:
            payload = request.json; payload['id'] = fid
            data['flowcharts'][i] = payload; save_data(data); return jsonify(data['flowcharts'][i])
    return jsonify({'error': 'not found'}), 404

@app.route('/api/flowcharts/<fid>', methods=['DELETE'])
def delete_flowchart(fid):
    data = load_data()
    data['flowcharts'] = [f for f in data['flowcharts'] if f['id'] != fid]
    save_data(data); return jsonify({'ok': True})

# ── VERSIONS ──────────────────────────────────────────────────────────────────
@app.route('/api/versions', methods=['GET'])
def get_versions():
    data = load_data(); pid = request.args.get('project')
    return jsonify([v for v in data['versions'] if v.get('project_id') == pid] if pid else data['versions'])

@app.route('/api/versions', methods=['POST'])
def add_version():
    data = load_data()
    v = request.json; v['id'] = str(uuid.uuid4()); v['created_at'] = now()
    data['versions'].append(v); save_data(data); return jsonify(v), 201

@app.route('/api/versions/<vid>', methods=['PUT'])
def update_version(vid):
    data = load_data()
    for i, v in enumerate(data['versions']):
        if v['id'] == vid: data['versions'][i].update(request.json); save_data(data); return jsonify(data['versions'][i])
    return jsonify({'error': 'not found'}), 404

@app.route('/api/versions/<vid>', methods=['DELETE'])
def delete_version(vid):
    data = load_data()
    data['versions'] = [v for v in data['versions'] if v['id'] != vid]
    save_data(data); return jsonify({'ok': True})

# ── MAPA ──────────────────────────────────────────────────────────────────────
@app.route('/api/mapa', methods=['GET'])
def get_mapa():
    data = load_data(); pid = request.args.get('project')
    return jsonify([m for m in data['mapa'] if m.get('project_id') == pid] if pid else data['mapa'])

@app.route('/api/mapa', methods=['POST'])
def add_mapa():
    data = load_data()
    m = request.json; m['id'] = str(uuid.uuid4()); m['created_at'] = now()
    data['mapa'].append(m); save_data(data); return jsonify(m), 201

@app.route('/api/mapa/<mid>', methods=['PUT'])
def update_mapa(mid):
    data = load_data()
    for i, m in enumerate(data['mapa']):
        if m['id'] == mid: data['mapa'][i].update(request.json); save_data(data); return jsonify(data['mapa'][i])
    return jsonify({'error': 'not found'}), 404

@app.route('/api/mapa/<mid>', methods=['DELETE'])
def delete_mapa(mid):
    data = load_data()
    data['mapa'] = [m for m in data['mapa'] if m['id'] != mid]
    save_data(data); return jsonify({'ok': True})

# ── GIT ───────────────────────────────────────────────────────────────────────
@app.route('/api/git-log', methods=['GET'])
def git_log():
    path = request.args.get('path','').strip(); limit = int(request.args.get('limit',30))
    if not path or not os.path.isdir(path): return jsonify({'error': 'Caminho inválido'}), 400
    try:
        tag_r = subprocess.run(['git','tag','--sort=-version:refname','--format=%(refname:short)|%(creatordate:short)|%(subject)'],cwd=path,capture_output=True,text=True,timeout=10)
        tags = [{'ref':p[0],'date':p[1] if len(p)>1 else '','subject':p[2] if len(p)>2 else ''} for p in [l.split('|') for l in tag_r.stdout.strip().splitlines()] if p[0]]
        log_r = subprocess.run(['git','log','--pretty=format:%h|%ad|%s|%D','--date=short',f'-{limit}'],cwd=path,capture_output=True,text=True,timeout=10)
        commits = [{'hash':p[0] if len(p)>0 else '','date':p[1] if len(p)>1 else '','subject':p[2] if len(p)>2 else '','refs':p[3] if len(p)>3 else ''} for p in [l.split('|') for l in log_r.stdout.strip().splitlines()]]
        return jsonify({'tags': tags[:limit], 'commits': commits})
    except Exception as e: return jsonify({'error': str(e)}), 500

# ── SEED DEMO DATA ────────────────────────────────────────────────────────────

# ── SYNC MANUAL DE SEED ───────────────────────────────────────────────────────
@app.route('/api/seed/sync', methods=['POST'])
def seed_sync():
    """Sincroniza manualmente os dados atuais → seeds individuais USR_*.json."""
    token, _ = _get_token()
    user = _get_current_user(token) if token else None
    if not user: return jsonify({'error': 'Não autenticado'}), 401
    email = (user.get('email') or '').lower()
    data  = load_data()
    _split_and_save_usr(data, email)
    # Invalida cache para forçar re-merge na próxima leitura
    global _cache_ts; _cache_ts = 0.0
    fname = os.path.basename(_get_data_file(email))
    logging.info(f'seed/sync manual: {email} → {fname}')
    return jsonify({'ok': True, 'file': fname,
                    'message': f'Seed sincronizado com sucesso ({fname})'})

@app.route('/api/seed', methods=['POST'])
def seed():
    data_req, err = _admin_required()
    if err: return err
    data = data_req
    if data['projects']: return jsonify({'ok': True, 'count': 0})
    today = now()

    # ── Projeto 1: Torre Web ──────────────────────────────────────────────────
    pid1 = str(uuid.uuid4())
    data['projects'].append({'id':pid1,'name':'Torre Web','color':'#22d3ee','icon':'🗼','created_at':today})

    # ── Projeto 2: Tracker ────────────────────────────────────────────────────
    pid2 = str(uuid.uuid4())
    data['projects'].append({'id':pid2,'name':'Tracker','color':'#a78bfa','icon':'📋','created_at':today})

    # ── Contatos demo ─────────────────────────────────────────────────────────
    CONTACTS = [
        {"nome":"Fernanda Lima",      "empresa":"Arezzo","cargo":"Gerente de Compras — Calçados",   "email":"fernanda.lima@arezzo.com.br",    "telefone":"11 99101-2030"},
        {"nome":"Carlos Eduardo Mota","empresa":"Arezzo","cargo":"Coordenador de Planejamento",      "email":"carlos.mota@arezzo.com.br",      "telefone":"11 99102-4050"},
        {"nome":"Priya Nair",         "empresa":"Arezzo","cargo":"Head de Dados e Analytics",        "email":"priya.nair@arezzo.com.br",       "telefone":"11 99103-6070"},
        {"nome":"Marcos Teixeira",    "empresa":"Arezzo","cargo":"Gerente de TI",                    "email":"marcos.teixeira@arezzo.com.br",  "telefone":"11 99104-8090"},
        {"nome":"Beatriz Andrade",    "empresa":"Arezzo","cargo":"Analista de Processos",            "email":"beatriz.andrade@arezzo.com.br",  "telefone":"11 99105-1020"},
        {"nome":"Rafael Souza",       "empresa":"Parceiro — Agência Digital","cargo":"Gerente de Projetos","email":"rafael.souza@parceiro.com","telefone":"11 98201-3040"},
    ]
    for c in CONTACTS:
        c['id'] = str(uuid.uuid4()); c['created_at'] = today
        data.setdefault('contacts', []).append(c)

    # Indexar contatos por nome para referenciar nos itens
    cmap = {c['nome']: c for c in data['contacts']}

    ITEMS = [
        # Torre Web — concluídos
        {"project_id":pid1,"titulo":"PME/Cobertura/Giro — fix do toggle de métricas","descricao":"Toggle alternava entre PME e Cobertura sem persistir o estado selecionado ao trocar de loja.","tipo":"bug","status":"concluido","categoria":"UX / Interface","prioridade":"P1","sprint":"Jul W1","esforco":"S","solicitante_nome":"Fernanda Lima","solicitante_id":cmap["Fernanda Lima"]["id"]},
        {"project_id":pid1,"titulo":"Geração de síntese na análise executiva via LLM","descricao":"Endpoint que gera texto de síntese automático usando GPT-4o com os dados da visão executiva.","tipo":"feature","status":"concluido","categoria":"Dados","prioridade":"P2","sprint":"Jul W1","esforco":"L","solicitante_nome":"Priya Nair","solicitante_id":cmap["Priya Nair"]["id"]},
        {"project_id":pid1,"titulo":"Cache de resultados SharePoint — TTL 10 min","descricao":"Resultados de consulta ao SharePoint agora são cacheados por 10 minutos para reduzir latência.","tipo":"melhoria","status":"concluido","categoria":"Performance","prioridade":"P2","sprint":"Jul W2","esforco":"M"},
        {"project_id":pid1,"titulo":"Exportação Excel da visão de cobertura","descricao":"Botão exportar na tela de cobertura gera .xlsx com todas as lojas e métricas filtradas.","tipo":"feature","status":"concluido","categoria":"Dados","prioridade":"P3","sprint":"Jun W4","esforco":"M","solicitante_nome":"Carlos Eduardo Mota","solicitante_id":cmap["Carlos Eduardo Mota"]["id"]},

        # Torre Web — em andamento
        {"project_id":pid1,"titulo":"Filtro de cluster por regional no mapa de calor","descricao":"Adicionar dropdown de regional para filtrar o mapa de calor de cobertura por agrupamento geográfico.","tipo":"feature","status":"andamento","categoria":"UX / Interface","prioridade":"P1","sprint":"Jul W3","esforco":"M","solicitante_nome":"Fernanda Lima","solicitante_id":cmap["Fernanda Lima"]["id"],"fonte_nome":"Beatriz Andrade","fonte_id":cmap["Beatriz Andrade"]["id"]},
        {"project_id":pid1,"titulo":"Refactor da camada de acesso ao SharePoint","descricao":"Separar sp_get_json e sp_list_files em módulo próprio com retry automático e logging estruturado.","tipo":"refactor","status":"andamento","categoria":"Tecnologia","prioridade":"P2","sprint":"Jul W3","esforco":"L"},
        {"project_id":pid1,"titulo":"Dashboard de acompanhamento por comprador","descricao":"Nova visão que agrega métricas de PME, cobertura e giro por comprador responsável.","tipo":"feature","status":"andamento","categoria":"Dados","prioridade":"P1","sprint":"Jul W3","esforco":"XL","solicitante_nome":"Carlos Eduardo Mota","solicitante_id":cmap["Carlos Eduardo Mota"]["id"],"fonte_nome":"Priya Nair","fonte_id":cmap["Priya Nair"]["id"]},

        # Torre Web — backlog
        {"project_id":pid1,"titulo":"Alertas automáticos de ruptura via email","descricao":"Envio diário de email com lojas em ruptura crítica (cobertura < 5 dias) para o time de compras.","tipo":"feature","status":"backlog","categoria":"Integração","prioridade":"P1","sprint":"Jul W4","esforco":"L","solicitante_nome":"Fernanda Lima","solicitante_id":cmap["Fernanda Lima"]["id"]},
        {"project_id":pid1,"titulo":"Modo comparativo — duas safras lado a lado","descricao":"Permitir comparar métricas de duas safras distintas na mesma visualização.","tipo":"feature","status":"backlog","categoria":"UX / Interface","prioridade":"P2","sprint":"Ago W1","esforco":"XL"},
        {"project_id":pid1,"titulo":"Performance da query de giro — índice na tabela de movimentação","descricao":"Query de giro ultrapassa 4s em lojas com alto volume. Adicionar índice composto.","tipo":"melhoria","status":"backlog","categoria":"Performance","prioridade":"P2","sprint":"Jul W4","esforco":"S","fonte_nome":"Marcos Teixeira","fonte_id":cmap["Marcos Teixeira"]["id"]},
        {"project_id":pid1,"titulo":"Tratamento de erro quando SharePoint está offline","descricao":"Exibir mensagem amigável e dados do último cache válido quando SharePoint retorna 503.","tipo":"bug","status":"backlog","categoria":"UX / Interface","prioridade":"P3","sprint":"Ago W1","esforco":"S"},

        # Tracker — concluídos
        {"project_id":pid2,"titulo":"Sistema de autenticação via Device Code (Torre Web pattern)","descricao":"Substituir modal de login pelo fluxo de device code da Microsoft, com tela /auth dedicada e cache DPAPI.","tipo":"feature","status":"concluido","categoria":"Tecnologia","prioridade":"P1","sprint":"Jul W2","esforco":"L","solicitante_nome":"Marcos Teixeira","solicitante_id":cmap["Marcos Teixeira"]["id"]},
        {"project_id":pid2,"titulo":"Controle de propriedade de itens (owner_id)","descricao":"Cada item registra quem criou. Somente o dono ou admin pode editar/apagar. Frontend esconde botões.","tipo":"feature","status":"concluido","categoria":"Processo","prioridade":"P1","sprint":"Jul W3","esforco":"M"},
        {"project_id":pid2,"titulo":"Remoção da aba Agenda Outlook","descricao":"Agenda removida por depender de Calendars.Read bloqueado no tenant. Substituída por Dashboard.","tipo":"melhoria","status":"concluido","categoria":"UX / Interface","prioridade":"P2","sprint":"Jul W3","esforco":"S"},

        # Tracker — em andamento
        {"project_id":pid2,"titulo":"Dashboard de resumo por especialista","descricao":"Nova aba com stats gerais, cards por especialista com suas demandas principais e itens críticos.","tipo":"feature","status":"andamento","categoria":"UX / Interface","prioridade":"P1","sprint":"Jul W3","esforco":"M"},

        # Tracker — backlog
        {"project_id":pid2,"titulo":"Notificações de prazo próximo (toast + badge)","descricao":"Mostrar toast na abertura quando há itens com prazo em 3 dias ou menos no projeto ativo.","tipo":"feature","status":"backlog","categoria":"UX / Interface","prioridade":"P2","sprint":"Jul W4","esforco":"S"},
        {"project_id":pid2,"titulo":"Export PDF do roadmap/mapa","descricao":"Botão para exportar o mapa de projetos como PDF com layout landscape.","tipo":"feature","status":"backlog","categoria":"Dados","prioridade":"P3","sprint":"Ago W1","esforco":"M"},
        {"project_id":pid2,"titulo":"Filtro de assignee no Kanban e Processos","descricao":"Dropdown para filtrar cards por responsável em todas as visões de board.","tipo":"melhoria","status":"backlog","categoria":"UX / Interface","prioridade":"P2","sprint":"Jul W4","esforco":"S"},
    ]
    total = 0
    for item in ITEMS:
        item['id'] = str(uuid.uuid4()); item['created_at'] = today
        data['items'].append(item); total += 1
    save_data(data); return jsonify({'ok': True, 'count': total, 'contacts': len(CONTACTS)})

# ── SEEDS ─────────────────────────────────────────────────────────────────────
import shutil

def safe_seed_filename(name):
    safe = name.replace('/','').replace('\\','').replace('..','').strip()
    if not safe.endswith('.json'): safe += '.json'
    return safe

def get_seed_data(name):
    """Busca seed: local → OneDrive → SharePoint (Graph API)."""
    filename = safe_seed_filename(name)
    # 1. Local
    fp = os.path.join(SEED_DIR, filename)
    if os.path.exists(fp):
        try:
            with open(fp, encoding='utf-8') as f: return json.load(f), None
        except Exception: pass
    # 2. OneDrive local
    if _od_available():
        od_fp = os.path.join(ONEDRIVE_PATH, 'seeds', filename)
        if os.path.exists(od_fp):
            try:
                with open(od_fp, encoding='utf-8') as f: return json.load(f), None
            except Exception: pass
    # 3. Graph API (fallback remoto)
    data, err = sp_get_json(f'{SP_SEEDS}/{filename}')
    if data: return data, None
    return None, f'Seed {name} não encontrado'

def _seed_meta(filename, d):
    meta = d.get('_meta',{}); items = d.get('items',[])
    especialista = meta.get('especialista') or _parse_especialista(filename) or ''
    return {'filename':filename,'name':filename.replace('.json',''),
            'created_at':meta.get('created_at',''),'especialista':especialista,
            'n_projects':len(d.get('projects',[])),'n_total':len(items),
            'n_finalizados':len([i for i in items if i.get('status') in STATUS_FINALIZADOS]),
            'n_pendentes':len([i for i in items if i.get('status') in STATUS_PENDENTES]),
            'n_outros':len([i for i in items if i.get('status') in STATUS_OUTROS]),'size_kb':0}

# Cache em memória para a lista de seeds do SharePoint
# {'data': [...] | None, 'ts': float}
_seeds_cache: dict = {'data': None, 'ts': 0.0}
_SEEDS_CACHE_TTL = 0  # 0 = só atualiza via botão manual (/api/seeds/refresh)

def _fetch_seeds_from_sp():
    """Busca lista de seeds do SharePoint e atualiza o cache. Retorna lista."""
    sp_files, _ = sp_list_files(SP_SEEDS)
    if not sp_files:
        return None
    seeds = []
    for f in sorted(sp_files, key=lambda x: x.get('name',''), reverse=True):
        fname = f.get('name','')
        if not fname.endswith('.json'): continue
        d, _ = sp_get_json(f'{SP_SEEDS}/{fname}')
        if d: seeds.append(_seed_meta(fname, d))
    _seeds_cache['data'] = seeds
    _seeds_cache['ts'] = time.time()
    return seeds

@app.route('/api/seeds', methods=['GET'])
def list_seeds():
    # Usa cache se disponível (atualização é sempre manual via /api/seeds/refresh)
    if _seeds_cache['data'] is not None:
        return jsonify(_seeds_cache['data'])
    # Primeira chamada: tenta SP; se falhar, cai para arquivos locais
    sp_seeds = _fetch_seeds_from_sp()
    if sp_seeds is not None:
        return jsonify(sp_seeds)
    # Fallback local
    seeds = []
    for fn in sorted(os.listdir(SEED_DIR), reverse=True):
        if not fn.endswith('.json'): continue
        fp = os.path.join(SEED_DIR, fn)
        try:
            with open(fp, encoding='utf-8') as f: d = json.load(f)
            meta = d.get('_meta',{}); items = d.get('items',[])
            seeds.append({'filename':fn,'name':fn.replace('.json',''),'created_at':meta.get('created_at',''),
                          'n_projects':len(d.get('projects',[])),'n_total':len(items),
                          'n_finalizados':len([i for i in items if i.get('status') in STATUS_FINALIZADOS]),
                          'n_pendentes':len([i for i in items if i.get('status') in STATUS_PENDENTES]),
                          'n_outros':len([i for i in items if i.get('status') in STATUS_OUTROS]),
                          'size_kb':round(os.path.getsize(fp)/1024,1)})
        except Exception: pass
    return jsonify(seeds)

@app.route('/api/seeds/refresh', methods=['POST'])
@limiter.limit("5 per minute")
def refresh_seeds():
    """Força re-busca da lista de seeds — OneDrive local ou SharePoint."""
    token = require_auth()
    if token is not None: return token
    _seeds_cache['data'] = None
    _seeds_cache['ts'] = 0.0

    # Tenta OneDrive local primeiro
    if _od_available():
        od_files = od_list_files('seeds')
        if od_files:
            seeds = []
            for fname in od_files:
                fp = os.path.join(ONEDRIVE_PATH, 'seeds', fname)
                try:
                    with open(fp, 'r', encoding='utf-8') as f:
                        d = json.load(f)
                    seeds.append(_seed_meta(fname, d))
                except Exception: pass
            if seeds:
                _seeds_cache['data'] = seeds
                _seeds_cache['ts'] = time.time()
                return jsonify({'ok': True, 'source': 'onedrive', 'count': len(seeds)})

    # Fallback: Graph API
    sp_seeds = _fetch_seeds_from_sp()
    if sp_seeds is not None:
        return jsonify({'ok': True, 'source': 'sharepoint', 'count': len(sp_seeds)})
    return jsonify({'ok': False, 'source': 'none', 'msg': 'Não foi possível conectar ao SharePoint'}), 503

@app.route('/api/seeds', methods=['POST'])
@limiter.limit("10 per hour")
def criar_seed():
    data_req, err = _lider_or_admin_required()
    if err: return err
    body = request.json or {}
    especialista = (body.get('especialista') or '').strip() or None
    name = body.get('name', seed_name_auto(especialista)).strip().upper()
    snap = json.loads(json.dumps(load_data()))
    snap['_meta'] = {'name':name,'especialista':especialista or '','created_at':datetime.now().strftime('%d/%m/%Y %H:%M')}
    filename = safe_seed_filename(name)
    # Sempre salva localmente primeiro
    local_path = os.path.join(SEED_DIR, filename)
    with open(local_path, 'w', encoding='utf-8') as f:
        json.dump(snap, f, ensure_ascii=False, indent=2)
    logging.info(f'Seed salvo localmente: {local_path}')
    # Tenta OneDrive local
    od_ok = False
    if _od_available():
        od_ok, od_path = od_write_json(f'seeds/{filename}', snap)
        if od_ok: logging.info(f'Seed copiado para OneDrive: {od_path}')

    # Tenta Graph API (não bloqueia se falhar)
    sp_ok = False
    if not od_ok:
        sp_ok, sp_msg = sp_put_json(f'{SP_SEEDS}/{filename}', snap)
        if sp_ok: logging.info(f'Seed enviado ao SP via API: {filename}')
        else: logging.warning(f'Seed SP falhou ({sp_msg})')

    return jsonify({'ok':True,'name':name,'filename':filename,
                    'especialista':especialista or '','local_path':local_path,
                    'sp_ok': od_ok or sp_ok, 'via': 'onedrive' if od_ok else ('graph' if sp_ok else 'local_only')})

@app.route('/api/seeds/<name>', methods=['GET'])
def get_seed(name):
    d, err = get_seed_data(name)
    if d is None: return jsonify({'error': err or 'not found'}), 404
    return jsonify(d)

@app.route('/api/seeds/<name>/restaurar', methods=['POST'])
def restaurar_seed(name):
    data_req, err = _lider_or_admin_required()
    if err: return err
    snap, serr = get_seed_data(name)
    if snap is None: return jsonify({'error': serr or 'not found'}), 404
    body = request.json or {}
    bak_name = 'PRE_RESTORE_' + datetime.now().strftime('%Y%m%dT%H%M%S')
    data_atual = load_data()
    bak_snap = json.loads(json.dumps(data_atual))
    bak_snap['_meta'] = {'name':'backup_auto','created_at':datetime.now().strftime('%d/%m/%Y %H:%M')}
    bak_filename = safe_seed_filename(bak_name)
    bak_path = os.path.join(SEED_DIR, bak_filename)
    with open(bak_path, 'w', encoding='utf-8') as f:
        json.dump(bak_snap, f, ensure_ascii=False, indent=2)
    logging.info(f'Backup seed salvo: {bak_path}')
    # Sincroniza backup: OneDrive primeiro, Graph API como fallback
    if _od_available():
        od_write_json(f'seeds/{bak_filename}', bak_snap)
    else:
        sp_put_json(f'{SP_SEEDS}/{bak_filename}', bak_snap)
    snap.pop('_meta', None)
    snap['users'] = data_atual.get('users',[])
    if body.get('levar_inacabados', False):
        snap_ids = {i['id'] for i in snap.get('items',[])}
        extras = [i for i in data_atual.get('items',[]) if i.get('status') in STATUS_PENDENTES and i['id'] not in snap_ids]
        snap.setdefault('items',[]).extend(extras)
    save_data(snap)
    return jsonify({'ok':True,'backup':bak_filename,'restored':True})

@app.route('/api/seeds/fechar', methods=['POST'])
def fechar_projeto():
    data_req, err = _lider_or_admin_required()
    if err: return err
    body = request.json or {}
    especialista = (body.get('especialista') or '').strip() or None
    name = body.get('name', seed_name_auto(especialista)).strip().upper()
    levar_inacab = body.get('levar_inacabados', True)
    data = data_req
    snap = json.loads(json.dumps(data))
    snap['_meta'] = {'name':name,'especialista':especialista or '','created_at':datetime.now().strftime('%d/%m/%Y %H:%M')}
    filename = safe_seed_filename(name)
    local_path = os.path.join(SEED_DIR, filename)
    with open(local_path, 'w', encoding='utf-8') as f:
        json.dump(snap, f, ensure_ascii=False, indent=2)
    logging.info(f'Seed fechar salvo: {local_path}')
    # Sincroniza: OneDrive primeiro, Graph API como fallback
    od_ok = False
    if _od_available():
        od_ok, od_path = od_write_json(f'seeds/{filename}', snap)
        if od_ok: logging.info(f'Seed fechar copiado para OneDrive: {od_path}')
    sp_ok = False
    if not od_ok:
        sp_ok, sp_msg = sp_put_json(f'{SP_SEEDS}/{filename}', snap)
        if sp_ok: logging.info(f'Seed fechar enviado ao SP via API: {filename}')
        else: logging.warning(f'Seed fechar SP falhou ({sp_msg}), mantido só local')
    data["items"] = [i for i in data["items"] if i.get("status") in STATUS_PENDENTES] if levar_inacab else []
    save_data(data)
    return jsonify({"ok":True,"name":name,"n_levados":len(data["items"]),"especialista":especialista or '',
                    "local_path":local_path,"sp_ok": od_ok or sp_ok,
                    "via": 'onedrive' if od_ok else ('graph' if sp_ok else 'local_only')})

@app.route('/api/seeds/sp/upload/<path:name>', methods=['POST'])
@limiter.limit("20 per hour")
def sp_upload_seed(name):
    data_req, err = _lider_or_admin_required()
    if err: return err
    filename = safe_seed_filename(name)
    fp = os.path.join(SEED_DIR, filename)
    if not os.path.exists(fp):
        return jsonify({'error': 'Seed local nao encontrado'}), 404
    try:
        with open(fp, encoding='utf-8') as f: d = json.load(f)
    except Exception as e:
        return jsonify({'error': str(e)}), 500
    # Tenta OneDrive primeiro, Graph API como fallback
    if _od_available():
        od_ok, od_path = od_write_json(f'seeds/{filename}', d)
        if od_ok:
            _seeds_cache['data'] = None
            return jsonify({'ok': True, 'filename': filename, 'via': 'onedrive', 'msg': 'Copiado para OneDrive'})
    ok, msg = sp_put_json(f'{SP_SEEDS}/{filename}', d)
    if ok:
        _seeds_cache['data'] = None
        return jsonify({'ok': True, 'filename': filename, 'via': 'graph', 'msg': 'Enviado para SharePoint'})
    return jsonify({'ok': False, 'msg': msg or 'Falha no upload'}), 503

@app.route('/api/seeds/sp/download/<path:name>', methods=['POST'])
@limiter.limit("20 per hour")
def sp_download_seed(name):
    token, err = _get_token()
    if not token: return jsonify({'error': 'Nao autenticado'}), 401
    filename = safe_seed_filename(name)
    d, sp_err = sp_get_json(f'{SP_SEEDS}/{filename}')
    if d is None:
        return jsonify({'error': sp_err or 'Seed nao encontrado no SharePoint'}), 404
    fp = os.path.join(SEED_DIR, filename)
    try:
        with open(fp, 'w', encoding='utf-8') as f:
            json.dump(d, f, ensure_ascii=False, indent=2)
    except Exception as e:
        return jsonify({'error': str(e)}), 500
    return jsonify({'ok': True, 'filename': filename, 'msg': 'Baixado do SharePoint'})


# ── SMART SYNC (merge por ownership) ─────────────────────────────────────────
@app.route('/api/sp/smart-sync', methods=['POST'])
@limiter.limit("30 per hour")
def smart_sync():
    """Sincroniza dados locais com SharePoint usando merge por ownership.

    Estratégia:
    - items, projects, flowcharts, versions, mapa:
        Mantém do SP tudo que NÃO é meu; substitui/adiciona o que é meu (owner_id).
    - contacts: upsert por id (adiciona/atualiza os meus, mantém dos outros).
    - calendario: upsert por id (compartilhado — mesmo comportamento).

    Direção: local → SP (upload com merge). Retorna o JSON final salvo.
    """
    token, _ = _get_token()
    user = _get_current_user(token) if token else None
    if not user: return jsonify({'error': 'Não autenticado'}), 401

    uid = user['id']
    local = load_data()

    # Baixa versão atual do SP
    sp_data, sp_err = sp_get_json('tracker_data.json')
    if sp_data is None:
        # SP não tem arquivo ainda — sobe o local inteiro
        save_data(local)
        return jsonify({'ok': True, 'mode': 'full_upload', 'msg': 'Primeiro upload — dados enviados integralmente.'})

    def merge_owned(sp_list, local_list, key='id'):
        """Mantém itens do SP que não são meus; substitui/adiciona os meus do local."""
        my_local = {item[key]: item for item in local_list if item.get('owner_id') == uid}
        result = [item for item in sp_list if item.get('owner_id') != uid]
        result.extend(my_local.values())
        return result

    def upsert_shared(sp_list, local_list, key='id'):
        """Shared resources: upsert por id — adiciona/atualiza entradas locais, mantém demais do SP."""
        sp_map = {item[key]: item for item in sp_list}
        for item in local_list:
            sp_map[item[key]] = item  # local sempre ganha (último que editou)
        return list(sp_map.values())

    merged = {}
    merged['projects']   = merge_owned(sp_data.get('projects', []),   local.get('projects', []))
    merged['items']      = merge_owned(sp_data.get('items', []),      local.get('items', []))
    merged['flowcharts'] = merge_owned(sp_data.get('flowcharts', []), local.get('flowcharts', []))
    merged['versions']   = merge_owned(sp_data.get('versions', []),   local.get('versions', []))
    merged['mapa']       = merge_owned(sp_data.get('mapa', []),       local.get('mapa', []))
    # Compartilhados: upsert
    merged['contacts']   = upsert_shared(sp_data.get('contacts', []),   local.get('contacts', []))
    merged['calendario'] = upsert_shared(sp_data.get('calendario', []), local.get('calendario', []))
    # Usuários: sempre do SP (não sobrescrever gestão de usuários)
    merged['users']      = sp_data.get('users', local.get('users', []))

    save_data(merged)
    counts = {k: len(v) for k, v in merged.items() if isinstance(v, list)}
    return jsonify({'ok': True, 'mode': 'smart_merge', 'counts': counts,
                    'msg': f'Sincronização concluída. Seus dados mesclados com SharePoint.'})


# ── SP DOWNLOAD / UPLOAD MAIN DATA ───────────────────────────────────────────
@app.route('/api/sp/download-main', methods=['POST'])
@limiter.limit("60 per hour")
def sp_download_main():
    """Baixa TODOS os tracker_*_data.json do SharePoint (todos os analistas).
    Tenta OneDrive local primeiro, fallback Graph API."""
    token, _ = _get_token()
    if not token: return jsonify({'error': 'Não autenticado'}), 401

    downloaded = []
    failed     = []

    # ── Descobre quais arquivos tracker_*_data.json existem ──────────────────
    all_files = set()

    if _od_available():
        # Lista raiz do OneDrive local
        root = ONEDRIVE_PATH
        try:
            for f in os.listdir(root):
                if f.startswith('tracker_') and f.endswith('_data.json'):
                    all_files.add(f)
        except Exception as e:
            logging.warning(f'od listdir raiz: {e}')

    # Também lista via Graph API (garante que novos arquivos no SP sejam pegos)
    sp_items, _ = sp_list_files('')   # raiz do SP_FOLDER
    for item in sp_items:
        name = item.get('name', '')
        if name.startswith('tracker_') and name.endswith('_data.json'):
            all_files.add(name)

    # Garante que o arquivo do usuário atual sempre está na lista
    email = (g.get('user_email') or '').lower()
    own_file = os.path.basename(_get_data_file(email))
    all_files.add(own_file)
    # Retrocompatibilidade: inclui legado se existir
    all_files.add('tracker_data.json')

    # ── Baixa cada arquivo ────────────────────────────────────────────────────
    source = 'onedrive' if _od_available() else 'graph_api'
    for sp_filename in sorted(all_files):
        data = None

        if _od_available():
            data, _ = od_read_json(sp_filename)

        if data is None:
            data, _ = sp_get_json(sp_filename)

        if data is None:
            # arquivo não existe no SP ainda — pula sem erro
            continue

        for k in _default_data(): data.setdefault(k, [])

        # Salva com o nome correto localmente
        local_path = os.path.join(BASE_DIR, sp_filename)
        try:
            with open(local_path, 'w', encoding='utf-8') as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
            downloaded.append(sp_filename)
            logging.info(f'download-main: {sp_filename} ← {source}')
        except Exception as e:
            failed.append(sp_filename)
            logging.error(f'download-main write {sp_filename}: {e}')

    if not downloaded:
        return jsonify({'error': 'not_found',
                        'message': 'Nenhum tracker_*_data.json encontrado no SharePoint.'}), 404

    # Invalida cache para recarregar com novos dados
    global _cache_ts; _cache_ts = 0.0

    return jsonify({
        'ok':        True,
        'source':    source,
        'files':     downloaded,
        'failed':    failed,
        'message':   f'{len(downloaded)} arquivo(s) baixado(s): {", ".join(downloaded)}',
    })

@app.route('/api/sp/push-main', methods=['POST'])
@limiter.limit("60 per hour")
def sp_push_main():
    """Envia tracker_*_data.json para o ONEDRIVE_PATH / Graph API.
    Regras:
      - Usuário comum: só pode subir o próprio arquivo
      - Admin / Lider:  pode subir todos
      - Não sobrescreve se versão do SP for mais recente (_modified_at)
    """
    token, _ = _get_token()
    if not token: return jsonify({'error': 'Não autenticado'}), 401

    email        = (g.get('user_email') or '').lower()
    role         = _get_role_from_config(email)
    is_privileged = role in ('admin', 'lider')
    own_file     = os.path.basename(_get_data_file(email))
    source       = 'onedrive' if _od_available() else 'graph_api'

    local_files = sorted(glob.glob(os.path.join(BASE_DIR, 'tracker_*_data.json')))
    if not local_files:
        return jsonify({'error': 'no_files', 'message': 'Nenhum tracker_*_data.json local encontrado'}), 404

    uploaded, failed, skipped, blocked = [], [], [], []

    for fp in local_files:
        fname = os.path.basename(fp)

        # ── Trava 1: permissão de escrita ─────────────────────────────────────
        if fname != own_file and not is_privileged:
            blocked.append(fname)
            logging.info(f'push-main bloqueado: {email} sem permissão para {fname}')
            continue

        try:
            with open(fp, 'r', encoding='utf-8') as f:
                local_data = json.load(f)
        except Exception as e:
            failed.append({'file': fname, 'reason': str(e)}); continue

        # ── Trava 2: versão mais recente vence ────────────────────────────────
        sp_data = None
        if _od_available():
            sp_data, _ = od_read_json(fname)
        if sp_data is None:
            sp_data, _ = sp_get_json(fname)
        if sp_data:
            local_ts = local_data.get('_modified_at', '')
            sp_ts    = sp_data.get('_modified_at', '')
            if sp_ts and local_ts and local_ts < sp_ts:
                skipped.append({'file': fname, 'sp_ts': sp_ts[:16], 'local_ts': local_ts[:16]})
                logging.info(f'push-main: {fname} ignorado — SP mais recente ({sp_ts})')
                continue

        # ── Upload ────────────────────────────────────────────────────────────
        ok = False
        if _od_available():
            ok, info = od_write_json(fname, local_data)
        if not ok:
            ok, info = sp_put_json(fname, local_data)

        if ok:
            uploaded.append(fname)
            logging.info(f'push-main: {fname} → {source}')
        else:
            failed.append({'file': fname, 'reason': info})

    return jsonify({
        'ok':       bool(uploaded),
        'source':   source,
        'uploaded': uploaded,
        'skipped':  skipped,
        'blocked':  blocked,
        'failed':   failed,
        'message':  (
            f'{len(uploaded)} enviado(s)' +
            (f', {len(skipped)} sem alteração' if skipped else '') +
            (f', {len(blocked)} sem permissão' if blocked else '') +
            (f', {len(failed)} erro(s)' if failed else '')
        ),
    })


@app.route('/api/debug/paths', methods=['GET'])
def debug_paths():
    """Retorna os caminhos de arquivo usados pelo Tracker. Útil para localizar seeds e dados."""
    return jsonify({
        'base_dir':  BASE_DIR,
        'data_file': DATA_FILE,
        'seed_dir':  SEED_DIR,
        'seeds':     sorted(os.listdir(SEED_DIR)) if os.path.exists(SEED_DIR) else [],
        'frozen':    getattr(__import__('sys'), 'frozen', False),
    })


@app.route('/api/sp/config', methods=['GET'])
def sp_config_get():
    """Retorna configuração atual de caminhos SP/OneDrive."""
    token, err = require_auth(), None
    if isinstance(token, tuple): return token
    cfg = {}
    if os.path.exists(SP_CONFIG_FILE):
        try:
            with open(SP_CONFIG_FILE, 'r', encoding='utf-8') as f: cfg = json.load(f)
        except Exception: pass
    od_ok = _od_available()
    return jsonify({
        'onedrive_path': ONEDRIVE_PATH,
        'onedrive_ok': od_ok,
        'configured': bool(ONEDRIVE_PATH),
        'source': 'config.py' if (_ONEDRIVE_PATH.strip() and os.path.isdir(_ONEDRIVE_PATH.strip())) else ('sp_config.json' if cfg else 'none'),
        'sp_config_file': SP_CONFIG_FILE,
    })

@app.route('/api/sp/config', methods=['POST'])
def sp_config_set():
    """Salva caminho OneDrive em sp_config.json e atualiza runtime."""
    global ONEDRIVE_PATH
    token, err = require_auth(), None
    if isinstance(token, tuple): return token
    body = request.json or {}
    new_path = (body.get('onedrive_path') or '').strip()
    if not new_path:
        return jsonify({'ok': False, 'error': 'Caminho não informado'}), 400
    if not os.path.isdir(new_path):
        return jsonify({'ok': False, 'error': f'Pasta não encontrada: {new_path}'}), 400
    # Salva no arquivo de config
    user = _get_current_user(_get_token()[0])
    cfg = {
        'onedrive_path': new_path,
        'configured_at': datetime.now().strftime('%d/%m/%Y %H:%M'),
        'configured_by': user.get('name','') if user else '',
    }
    try:
        with open(SP_CONFIG_FILE, 'w', encoding='utf-8') as f:
            json.dump(cfg, f, ensure_ascii=False, indent=2)
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)}), 500
    # Atualiza runtime (sem precisar reiniciar)
    ONEDRIVE_PATH = new_path
    logging.info(f'ONEDRIVE_PATH atualizado: {new_path}')
    return jsonify({'ok': True, 'onedrive_path': new_path, 'onedrive_ok': os.path.isdir(new_path)})

@app.route('/api/sp/status', methods=['GET'])
def sp_status():
    """Retorna disponibilidade do OneDrive local e da conexão Graph API."""
    od = _od_available()
    token, _ = _get_token()
    return jsonify({
        'onedrive_available': od,
        'onedrive_path': ONEDRIVE_PATH if od else '',
        'graph_authenticated': bool(token),
        'mode': 'onedrive' if od else ('graph' if token else 'offline'),
    })

@app.route("/api/shutdown", methods=["POST"])
def shutdown_server():
    import signal
    threading.Timer(0.3, lambda: os.kill(os.getpid(), signal.SIGTERM)).start()
    return jsonify({"ok": True, "msg": "Servidor encerrando..."})


# ── TRACKER CONFIG (cadastro de analistas, cargos) ───────────────────────────

@app.route('/api/config', methods=['GET'])
def get_tracker_config_route():
    """Retorna configuração de analistas (leitura livre para autenticados)."""
    cfg = _load_tracker_config()
    return jsonify(cfg)

@app.route('/api/config', methods=['POST'])
def update_tracker_config_route():
    """Atualiza config completa — admin/lider apenas."""
    email = (g.get('user_email') or '').lower()
    if _get_role_from_config(email) not in ('admin', 'lider'):
        return jsonify({'error': 'Permissão negada'}), 403
    body = request.json or {}
    cfg  = _load_tracker_config()
    if 'analysts' in body:
        cfg['analysts'] = body['analysts']
    _save_tracker_config(cfg)
    return jsonify({'ok': True, 'cfg': cfg})

@app.route('/api/config/analyst', methods=['POST'])
def add_analyst_route():
    """Adiciona ou atualiza analista — admin apenas."""
    email = (g.get('user_email') or '').lower()
    if _get_role_from_config(email) != 'admin':
        return jsonify({'error': 'Apenas admin pode cadastrar analistas'}), 403
    body = request.json or {}
    new_email = (body.get('email') or '').lower()
    if not new_email:
        return jsonify({'error': 'email obrigatório'}), 400
    cfg = _load_tracker_config()
    analyst = {
        'email':    new_email,
        'name':     body.get('name', ''),
        'role':     body.get('role', 'membro'),
        'initials': body.get('initials', ''),
        'color':    body.get('color', '#64748b'),
    }
    cfg['analysts'] = [a for a in cfg.get('analysts', [])
                       if (a.get('email') or '') != new_email]
    cfg['analysts'].append(analyst)
    _save_tracker_config(cfg)
    return jsonify({'ok': True, 'analyst': analyst}), 201

@app.route('/api/config/analyst/<path:analyst_email>', methods=['PUT'])
def update_analyst_route(analyst_email):
    """Atualiza analista — lider edita apenas a si mesmo; admin edita todos."""
    email    = (g.get('user_email') or '').lower()
    role     = _get_role_from_config(email)
    a_email  = analyst_email.lower()
    if role == 'membro':
        return jsonify({'error': 'Permissão negada'}), 403
    if role == 'lider' and email != a_email:
        return jsonify({'error': 'Lider só pode editar o próprio cadastro'}), 403
    body = request.json or {}
    cfg  = _load_tracker_config()
    for a in cfg.get('analysts', []):
        if (a.get('email') or '').lower() == a_email:
            for field in ('name', 'initials', 'color'):
                if field in body: a[field] = body[field]
            if 'role' in body and role == 'admin':
                a['role'] = body['role']
            _save_tracker_config(cfg)
            return jsonify({'ok': True, 'analyst': a})
    return jsonify({'error': 'Analista não encontrado'}), 404

@app.route('/api/config/analyst/<path:analyst_email>', methods=['DELETE'])
def delete_analyst_route(analyst_email):
    """Remove analista — admin apenas."""
    email = (g.get('user_email') or '').lower()
    if _get_role_from_config(email) != 'admin':
        return jsonify({'error': 'Apenas admin pode remover analistas'}), 403
    cfg    = _load_tracker_config()
    before = len(cfg.get('analysts', []))
    cfg['analysts'] = [a for a in cfg.get('analysts', [])
                       if (a.get('email') or '').lower() != analyst_email.lower()]
    if len(cfg['analysts']) == before:
        return jsonify({'error': 'Analista não encontrado'}), 404
    _save_tracker_config(cfg)
    return jsonify({'ok': True})

@app.route('/api/config/sync', methods=['POST'])
def sync_config_route():
    """Força re-leitura do tracker_config.json do OneDrive."""
    _tracker_cfg_cache['cfg'] = None
    _tracker_cfg_cache['ts']  = 0.0
    cfg = _load_tracker_config()
    return jsonify({'ok': True, 'analysts': len(cfg.get('analysts', []))})

if __name__ == '__main__':
    threading.Timer(1.2, lambda: webbrowser.open(f'http://localhost:{PORT}')).start()
    print(f'\n Tracker V4.1 iniciando em http://localhost:{PORT}\n')
    app.run(host=HOST, port=PORT, debug=False)
