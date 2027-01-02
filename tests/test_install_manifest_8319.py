from pathlib import Path
import ast
import os
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]


def installed_python_sources():
    return re.findall(r'^install_file "\$ROOT/look/(lk|[^"/]+\.py)" "\$HOME/\.local/share/look/[^"/]+"$',
                      (ROOT / 'install-look.sh').read_text(), re.M)


def test_look_local_modules_are_installed():
    modules = {path.stem: path for path in (ROOT / 'look').glob('*.py')}
    installed = {Path(name).stem for name in installed_python_sources() if name.endswith('.py')}
    pending = list(installed | {'lk'})
    visited = set()
    # A source checkout masks missing indirect dependencies, such as
    # lk -> visualizer_settings -> book_reader -> book_native.
    while pending:
        name = pending.pop()
        if name in visited:
            continue
        visited.add(name)
        path = ROOT / 'look/lk' if name == 'lk' else modules[name]
        for node in ast.walk(ast.parse(path.read_text())):
            if isinstance(node, ast.Import):
                imports = [alias.name.split('.')[0] for alias in node.names]
            elif isinstance(node, ast.ImportFrom) and node.module:
                imports = [node.module.split('.')[0]]
            else:
                continue
            pending.extend(module for module in imports if module in modules and module not in visited)
    missing = sorted(visited - installed - {'lk'})
    assert not missing, f'LOOK runtime dependencies not copied by installer: {missing}'


def stage_runtime(tmp_path):
    home = tmp_path / 'fresh-home'
    runtime = home / '.local/share/look'
    runtime.mkdir(parents=True)
    source = (ROOT / 'install-look.sh').read_text()
    helper = source[source.index('install_file() {'):source.index('\nverify_look_runtime() {')]
    commands = [line for line in source.splitlines() if line.startswith('install_file "$ROOT/look/')
                and any(line.startswith(f'install_file "$ROOT/look/{name}" ') for name in installed_python_sources())]
    env = dict(os.environ, ROOT=str(ROOT), HOME=str(home))
    subprocess.run(['bash', '-e', '-c', 'DRY=0\nrun(){ "$@"; }\n' + helper + '\n' + '\n'.join(commands)],
                   env=env, check=True, cwd=tmp_path)
    return home, runtime


def installed_check(home, tmp_path):
    source = (ROOT / 'install-look.sh').read_text()
    start = source.index('verify_look_runtime() {')
    end = source.index('\n}\n', start) + len('\n}\n')
    script = source[start:end] + '\nverify_look_runtime "$HOME/.local/share/look/lk"\n'
    # Deliberately offer the source tree: isolated Python must still ignore it.
    env = dict(os.environ, HOME=str(home), PYTHONPATH=str(ROOT / 'look'),
               PATH=str(Path(sys.executable).parent) + os.pathsep + os.environ.get('PATH', ''))
    return subprocess.run(['bash', '-e', '-c', script], env=env, cwd=tmp_path,
                          capture_output=True, text=True, timeout=30)


def test_fresh_installed_runtime_imports_without_source_checkout(tmp_path):
    home, runtime = stage_runtime(tmp_path)
    for name in installed_python_sources():
        assert (runtime / name).read_bytes() == (ROOT / 'look' / name).read_bytes()
    result = installed_check(home, tmp_path)
    assert result.returncode == 0, result.stderr
    assert not list(home.rglob('*.pid')), 'The import check must not start a service'


def test_installed_check_catches_the_missing_book_native_regression(tmp_path):
    home, runtime = stage_runtime(tmp_path)
    (runtime / 'book_native.py').unlink()
    result = installed_check(home, tmp_path)
    assert result.returncode != 0
    assert "No module named 'book_native'" in result.stderr
