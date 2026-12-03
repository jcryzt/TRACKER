from pathlib import Path
from zipfile import ZipFile


from package_server import package
from settings import load_environment


def test_package_contains_only_code_assets_and_example_config(tmp_path):
    source = Path(__file__).resolve().parents[1]
    archive = package(source, tmp_path / 'tracker-server.zip')
    with ZipFile(archive) as zipped:
        names = zipped.namelist()
    assert 'app.py' in names and 'auth.py' in names and '.env.example' in names
    assert 'static/js/core.js' in names and 'static/js/main.js' in names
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


