"""Run one unmodified fast-input suite against a locked, isolated Linux browser."""
import argparse
import hashlib
import json
import os
import subprocess
import sys
import tempfile
from importlib import metadata
from pathlib import Path

HERE = Path(__file__).resolve().parent
BROWSER_VERSION = '156.0.8078.79'
BROWSER_SHA256 = 'b1e32173f639e0eee91aae2fef4c370c623e3a26a7c9ba68a20349657ff41933'
COUNTS = {'core': 10, 'extra': 6, 'probes': 6}


def check_tools(browser):
    for line in (HERE / 'requirements-linux-x64.txt').read_text().splitlines():
        if not line or line.startswith('#'):
            continue
        package, version = line.split()[0].split('==')
        try:
            actual = metadata.version(package)
        except metadata.PackageNotFoundError:
            actual = 'missing'
        if actual != version:
            raise SystemExit(f'{package}: require {version}, got {actual}; see tests/fast-input/README.md')
    if not browser.is_file() or not os.access(browser, os.X_OK):
        raise SystemExit('Set EKDELTA_CHROMIUM to the locked headless binary; see tests/fast-input/README.md')
    with browser.open('rb') as f:
        if hashlib.file_digest(f, 'sha256').hexdigest() != BROWSER_SHA256:
            raise SystemExit(f'Wrong Chromium binary: require {BROWSER_VERSION}, SHA-256 {BROWSER_SHA256}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('html', type=Path)
    parser.add_argument('suite', choices=COUNTS)
    args = parser.parse_args()
    browser = Path(os.environ.get('EKDELTA_CHROMIUM',
                                  '/usr/lib/chromium/chromium-headless-shell')).resolve()
    check_tools(browser)
    command = [sys.executable, '-I', HERE / 'offline.py', sys.executable, '-I',
               HERE / 'regression.py', args.html.resolve(strict=True), browser, args.suite]
    with tempfile.TemporaryDirectory(prefix='ekdelta-fast-') as home:
        env = dict(PATH=os.defpath, LANG='C.UTF-8', HOME=home, TMPDIR=home,
                   XDG_CONFIG_HOME=home + '/config', XDG_CACHE_HOME=home + '/cache',
                   XDG_RUNTIME_DIR=home)
        proc = subprocess.run(command, env=env, capture_output=True, encoding='utf8')
    if proc.returncode:
        print(proc.stderr, file=sys.stderr, end='')
        for line in proc.stdout.splitlines():
            result = json.loads(line)
            if result['fail']:
                print(result['case'], 'expected:', repr(result['final']),
                      'reloaded:', repr(result['reload']['raw']), file=sys.stderr)
        return 1
    # An empty/short suite or a version mismatch must fail even with exit 0.
    rows = [json.loads(line) for line in proc.stdout.splitlines()]
    count = COUNTS[args.suite]
    if (len(rows) != count or len({row['case'] for row in rows}) != count
            or any(row['fail'] for row in rows)
            or f'Chromium {BROWSER_VERSION}' not in proc.stderr.splitlines()):
        raise SystemExit(f'Unexpected test count, result or runtime:\n{proc.stderr}')
    print(f'{args.suite}: {count}/{count}, Chromium {BROWSER_VERSION}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
