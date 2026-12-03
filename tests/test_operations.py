import io
import json
import shutil
from pathlib import Path
from zipfile import ZipFile

import pytest

from package_server import package
from settings import load_environment
from tests.conftest import MEMBRO, OTHER, make_data


def test_package_contains_only_code_assets_and_example_config(tmp_path):
    source = Path(__file__).resolve().parents[1]
    archive = package(source, tmp_path / 'tracker-server.zip')
    with ZipFile(archive) as zipped:
        names = zipped.namelist()
    assert 'app.py' in names and 'auth.py' in names and '.env.example' in names
    assert 'static/tracker.js' in names and 'static/Chart.LICENSE.md' in names
    assert not any('__pycache__' in name or name.endswith(('.pyc', '.sqlite3', '.db')) for name in names)
    assert not {'.env', 'config.py', 'config.json', 'tracker_data.json'}.intersection(names)
    assert not any(name.startswith(('kit/', 'seeds/', 'node_modules/')) for name in names)


def test_environment_values_are_literal_and_existing_environment_wins(tmp_path, monkeypatch):
    path = tmp_path / '.env'
    path.write_text('TRACKER_TEST_LITERAL="$(not_a_command)"\nTRACKER_TEST_EXISTING=from_file\n', encoding='utf-8')
    monkeypatch.delenv('TRACKER_TEST_LITERAL', raising=False)
    monkeypatch.setenv('TRACKER_TEST_EXISTING', 'from_process')
    load_environment(path)
    assert __import__('os').environ['TRACKER_TEST_LITERAL'] == '$(not_a_command)'
    assert __import__('os').environ['TRACKER_TEST_EXISTING'] == 'from_process'
    monkeypatch.delenv('TRACKER_TEST_LITERAL')


def test_real_powerpoint_export_and_download_ownership(ctx):
    if not shutil.which('node') or not (Path(ctx.app.config['SOURCE_DIR']) / 'node_modules' / 'pptxgenjs').exists():
        pytest.skip('Instale Node.js e execute npm ci para testar a exportação real')
    ctx.set_user(MEMBRO)
    ctx.write_data(make_data(projects=[{'id': 'p1', 'name': 'Projeto de teste', 'owner_id': MEMBRO['id']}],
        items=[{'id': 'i1', 'project_id': 'p1', 'titulo': 'Tarefa de teste', 'status': 'backlog'}]))
    response = ctx.client.post('/api/export/ppt', json={'project_id': 'p1', 'slides': ['capa', 'overview']})
    assert response.status_code == 200
    url = response.get_json()['url']
    download = ctx.client.get(url)
    assert download.status_code == 200
    with ZipFile(io.BytesIO(download.data)) as archive:
        assert 'ppt/presentation.xml' in archive.namelist()
    ctx.set_user(OTHER)
    assert ctx.client.get(url).status_code == 404
