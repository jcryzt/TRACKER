"""Explicit, offline JSON import and consistent SQLite backup commands."""
import json
from pathlib import Path

import click

import database
import services


def merge_json(source):
    """Read legacy replicas without changing or uploading any source file."""
    source = Path(source).resolve(strict=True)
    if not source.is_dir():
        raise ValueError('Informe a pasta do Tracker antigo')
    files = {p.name: p for p in sorted(source.glob('tracker_*_data.json'))}
    files.update({p.name: p for p in sorted((source / 'kit').glob('tracker_*_data.json'))})
    if not files:
        legacy = source / 'kit' / 'tracker_data.json'
        if not legacy.exists():
            legacy = source / 'tracker_data.json'
        if legacy.exists():
            files[legacy.name] = legacy
    replicas = []
    for name, path in files.items():
        with path.open(encoding='utf-8-sig') as file:
            data = json.load(file)
        if not isinstance(data, dict):
            raise ValueError('Arquivo de dados inválido: ' + name)
        replicas.append((data.get('_modified_at', ''), name, data))
    state = database.empty_state()
    deleted = {key: set() for key in database.COLLECTIONS}
    seen = {key: set() for key in database.COLLECTIONS}
    for _, _, replica in sorted(replicas, key=lambda entry: entry[:2], reverse=True):
        for key in database.COLLECTIONS:
            deleted[key].update(replica.get('_deleted', {}).get(key, []))
            for obj in replica.get(key, []):
                if not isinstance(obj, dict) or not isinstance(obj.get('id'), str) or not obj['id']:
                    raise ValueError('Registro sem ID válido em ' + key)
                if obj['id'] not in seen[key]:
                    state[key].append(obj)
                    seen[key].add(obj['id'])
        if not state['rot_processo'] and replica.get('rot_processo'):
            state['rot_processo'] = replica['rot_processo']
    for key in database.COLLECTIONS:
        state[key] = [obj for obj in state[key] if obj['id'] not in deleted[key]
            and obj.get('project_id') not in deleted['projects']
            and not (key == 'mapa' and obj.get('mapa_id') in deleted['mapas'])
            and not (key == 'rotina_tarefas' and obj.get('ciclo_id') in deleted['rotina_ciclos'])]
    cfg_path = source / 'config.json'
    cfg = json.loads(cfg_path.read_text(encoding='utf-8-sig')) if cfg_path.exists() else {'usuarios': []}
    if not isinstance(cfg, dict) or not isinstance(cfg.get('usuarios'), list):
        raise ValueError('Formato inválido de config.json')
    # Legacy per-user files contribute identity/presence, never executable credentials.
    for path in sorted((source / 'seeds').glob('USR_*.json')):
        meta = json.loads(path.read_text(encoding='utf-8-sig')).get('_meta', {})
        if meta.get('user_id') and not any(u['id'] == meta['user_id'] for u in state['users']):
            state['users'].append({'id': meta['user_id'], 'name': meta.get('user_name', ''),
                'email': meta.get('user_email', '').lower(), 'initials': meta.get('initials', '?'),
                'last_seen': meta.get('last_seen', ''), 'role': 'membro'})
    snapshots = []
    for path in sorted((source / 'seeds').glob('*.json')):
        if path.name.startswith('USR_'):
            continue
        snapshot = json.loads(path.read_text(encoding='utf-8-sig'))
        if isinstance(snapshot, dict) and isinstance(snapshot.get('items'), list):
            snapshots.append((path.stem.upper(), snapshot))
    return state, cfg, snapshots, len(files)


def import_json(source, apply=False):
    state, cfg, snapshots, count = merge_json(source)
    summary = {'source_files': count, 'records': {k: len(state[k]) for k in database.COLLECTIONS},
               'snapshots': len(snapshots), 'configured_users': len(cfg['usuarios']), 'applied': False}
    if not apply:
        return summary
    if not count:
        raise ValueError('Nenhum arquivo de dados encontrado; importação cancelada')
    conn = database.get_db()
    with database.transaction(conn):
        if conn.execute('SELECT 1 FROM records LIMIT 1').fetchone() or database.setting('json_import'):
            raise ValueError('O banco já contém dados; importe em um banco novo')
        if conn.execute('SELECT 1 FROM snapshots LIMIT 1').fetchone() or database.setting('permissions'):
            raise ValueError('O banco já contém configuração ou snapshots')
        services._save_config(cfg)
        database.write_state(state)
        for name, snapshot in snapshots:
            conn.execute('INSERT INTO snapshots VALUES (?, ?, ?)',
                         (name, json.dumps(snapshot, ensure_ascii=False), services.utcnow()))
        database.set_setting('json_import', {'completed_at': services.utcnow(), 'source_files': count})
    summary['applied'] = True
    return summary


def register_commands(app):
    @app.cli.command('import-json')
    @click.option('--source', required=True, type=click.Path(exists=True, file_okay=False))
    @click.option('--apply', is_flag=True, help='Importar em banco vazio. Sem esta opção, apenas simula.')
    def import_command(source, apply):
        try:
            click.echo(json.dumps(import_json(source, apply), ensure_ascii=False, indent=2))
        except (ValueError, OSError, json.JSONDecodeError) as exc:
            raise click.ClickException(str(exc)) from exc

    @app.cli.command('backup-db')
    @click.option('--output', required=True, type=click.Path(dir_okay=False))
    def backup_command(output):
        try:
            database.backup(output)
        except (ValueError, OSError, RuntimeError) as exc:
            raise click.ClickException(str(exc)) from exc
        click.echo('Backup concluído.')
