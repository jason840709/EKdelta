"""The real 83-check desktop verifier must reject mixed/missing renderer assets.
Run after python3 build.py. The temporary copy contains no profiles or node_modules.
"""
from pathlib import Path
import os
import shutil
import subprocess
import sys
import tempfile


def verify(root, name, good):
    proc = subprocess.run([sys.executable, '-I', 'verify/verify_release.py'],
                          cwd=root / 'desktop', capture_output=True, text=True,
                          env=dict(os.environ, EKDETA_APP_HTML=str(root / 'EKdelta_v1.3.2.html')))
    failed = [line for line in proc.stdout.splitlines() if line.startswith('FAIL ')]
    expected = [] if good else ['FAIL factory HTML matches root artifact']
    if (failed != expected or proc.returncode != (0 if good else 1) or
            f'{83 if good else 82}/83 passed' not in proc.stdout):
        raise AssertionError((name, failed, proc.stderr))
    print(name, 'accepted' if good else 'rejected: factory HTML matches root artifact')


def main():
    repo = Path(__file__).resolve().parents[2]
    with tempfile.TemporaryDirectory(prefix='ekdelta-factory-') as tmp:
        work = Path(tmp)
        tracked = subprocess.check_output(['git', 'ls-files', '-z', 'desktop'], cwd=repo)
        for filename in tracked.decode('utf-8').split('\0'):
            if not filename or filename.startswith('desktop/verify/results/'):
                continue
            dest = work / filename
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(repo / filename, dest)
        for filename in ['EKdelta_v1.3.2.html', 'target/renderer/inline-scanner.js',
                         'desktop/resources/default/app.html', 'desktop/resources/default/inline-scanner.js']:
            dest = work / filename
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(repo / filename, dest)
        html = work / 'desktop/resources/default/app.html'
        script = html.with_name('inline-scanner.js')
        page = html.read_bytes()
        js = script.read_bytes()
        marker = b'<script id="ekdelta-inline"'
        verify(work, 'original', True)
        script.unlink()
        verify(work, 'missing JS', False)
        script.write_bytes(js + b' ')
        verify(work, 'wrong JS', False)
        script.write_bytes(js)
        for name, changed in [
            ('wrong integrity', page.replace(b'integrity="sha256-', b'integrity="sha256-A', 1)),
            ('duplicate tag', page + marker + b'></script>'),
            ('extra byte', page + b' '),
            ('single page instead', (work / 'EKdelta_v1.3.2.html').read_bytes()),
        ]:
            html.write_bytes(changed)
            verify(work, name, False)


if __name__ == '__main__':
    main()
