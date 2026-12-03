"""Package only source assets; never recurse through runtime data or secrets."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

ROOT_FILES = (
    'app.py', 'auth.py', 'database.py', 'routes.py', 'services.py', 'settings.py',
    'migration.py', 'serve.py', 'package_server.py', 'requirements.txt',
    'requirements-dev.txt', 'pytest.ini', 'gerar_ppt.js', 'package.json',
    'package-lock.json', '.env.example', 'README.md',
)
ASSETS = {'tests': {'.py'}, 'templates': {'.html'}, 'static': {'.css', '.js', '.png', '.ico', '.md'}}


def package(source, destination):
    source, destination = Path(source).resolve(), Path(destination).resolve()
    paths = [source / name for name in ROOT_FILES]
    for folder, extensions in ASSETS.items():
        paths.extend(p for p in (source / folder).rglob('*') if p.is_file()
                     and p.suffix in extensions and '__pycache__' not in p.parts)
    destination.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(destination, 'w', ZIP_DEFLATED) as archive:
        for path in sorted(paths):
            archive.write(path, path.relative_to(source).as_posix())
    return destination


if __name__ == '__main__':
    root = Path(__file__).resolve().parent
    print(package(root, root / 'dist' / 'tracker-server.zip'))
