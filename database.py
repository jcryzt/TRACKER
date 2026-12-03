"""SQLite persistence. All users access this database through the local server."""
import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path

from flask import current_app, g

COLLECTIONS = ('projects', 'items', 'mapa', 'mapas', 'users', 'contacts', 'calendario')


def empty_state():
    return {name: [] for name in COLLECTIONS}


def connect(path):
    conn = sqlite3.connect(str(path), timeout=30, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA foreign_keys=ON')
    conn.execute('PRAGMA busy_timeout=30000')
    return conn


def initialize(path):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    conn = connect(path)
    try:
        conn.execute('PRAGMA journal_mode=WAL')
        conn.execute('PRAGMA synchronous=FULL')
        conn.executescript('''
            CREATE TABLE IF NOT EXISTS records (
                collection TEXT NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL,
                PRIMARY KEY (collection, id)
            );
            CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, payload TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS sessions (
                id TEXT PRIMARY KEY, payload TEXT NOT NULL, expires REAL NOT NULL
            );
            CREATE TABLE IF NOT EXISTS snapshots (
                name TEXT PRIMARY KEY, payload TEXT NOT NULL, created TEXT NOT NULL
            );
            PRAGMA user_version=1;
        ''')
        # Remove dados de telas que nao existem mais.
        conn.execute('DELETE FROM records WHERE collection NOT IN (%s)' % ','.join('?' * len(COLLECTIONS)),
                     COLLECTIONS)
        conn.execute("DELETE FROM settings WHERE key IN ('rot_processo', 'json_import')")
    finally:
        conn.close()


def get_db():
    if 'db' not in g:
        g.db = connect(current_app.config['DATABASE'])
    return g.db


def close_db(error=None):
    conn = g.pop('db', None)
    if conn is not None:
        if conn.in_transaction:
            conn.rollback()
        conn.close()


@contextmanager
def transaction(conn):
    """Serialize complete read-modify-write operations, even across processes."""
    if conn.in_transaction:
        yield conn
        return
    conn.execute('BEGIN IMMEDIATE')
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise


def setting(key, default=None):
    row = get_db().execute('SELECT payload FROM settings WHERE key=?', (key,)).fetchone()
    return json.loads(row['payload']) if row else default


def set_setting(key, value):
    get_db().execute('INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) '
                     'DO UPDATE SET payload=excluded.payload',
                     (key, json.dumps(value, ensure_ascii=False)))


def read_state():
    state = empty_state()
    for row in get_db().execute('SELECT collection,payload FROM records ORDER BY rowid'):
        if row['collection'] in state:
            state[row['collection']].append(json.loads(row['payload']))
    return state


def write_state(state):
    """Called inside a request transaction. A failed operation rolls back everything."""
    conn = get_db()
    if not conn.in_transaction:
        raise RuntimeError('A escrita exige uma transação do banco')
    for collection in COLLECTIONS:
        objects = state.get(collection, [])
        if not isinstance(objects, list):
            raise ValueError('Coleção inválida: ' + collection)
        ids = set()
        for obj in objects:
            oid = obj.get('id')
            if not isinstance(oid, str) or not oid or oid in ids:
                raise ValueError('ID inválido ou duplicado em ' + collection)
            ids.add(oid)
            conn.execute('INSERT INTO records VALUES (?, ?, ?) '
                         'ON CONFLICT(collection,id) DO UPDATE SET payload=excluded.payload',
                         (collection, oid, json.dumps(obj, ensure_ascii=False)))
        existing = conn.execute('SELECT id FROM records WHERE collection=?', (collection,)).fetchall()
        conn.executemany('DELETE FROM records WHERE collection=? AND id=?',
                         [(collection, row['id']) for row in existing if row['id'] not in ids])


def backup(destination):
    """Use SQLite's backup API so the WAL is included in a consistent snapshot."""
    source = get_db()
    if source.in_transaction:
        raise RuntimeError('Execute o backup fora de uma transação de escrita')
    destination = Path(destination)
    if destination.exists():
        raise FileExistsError('O arquivo de backup já existe')
    destination.parent.mkdir(parents=True, exist_ok=True)
    target = sqlite3.connect(str(destination))
    try:
        source.backup(target)
    finally:
        target.close()
