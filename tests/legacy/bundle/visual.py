"""Compare exact Chromium pixels. Not a substitute for a native Electron run.

From the repo root, after build.py, in a fresh offline Linux profile:
python3 tests/bundle/visual.py CHROMIUM EMPTY_OUTPUT_DIR [舊版實拍目錄] [--restore]
Only the standalone pages and the two desktop assets are read; no server.
"""
from io import BytesIO
from pathlib import Path
import argparse
import socket
import subprocess

from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
DESKTOP = ROOT / 'desktop/resources/default'
DRAFT = '# 色彩實驗\n\n觀察水面的顏色。\n\n## 結果\n\n比較 **晴天** 與 *雨天* 的差別。\n\n- 上午：淺藍\n- 下午：深藍\n'
MODES = {'twthesis': '電子版 1', 'twthesis-en': '臺灣論文（英文）', 'international': '國際期刊 REVTeX 4.2'}
BUILTINS = ['welcome', 'manual', 'notes', 'twthesis', 'twthesisEn', 'revtex']


def diff(a, b):
    x, y = [Image.open(BytesIO(data)).convert('RGB') for data in [a, b]]
    assert x.size == y.size
    pixels = ImageChops.difference(x, y)
    if pixels.getbbox() is None:
        return 0
    r, g, b = pixels.split()
    maximum = ImageChops.lighter(ImageChops.lighter(r, g), b)
    return x.width * x.height - maximum.histogram()[0]


def menu(page, name, item):
    page.locator('#menubar .mb-item').filter(has_text=name).first.click()
    page.locator('.dd-item').filter(has_text=item).first.click()


def screenshot(page, output):
    page.mouse.move(5, 720)
    page.evaluate('document.fonts.ready.then(() => true)')
    # Two equal frames can still include a temporary message for a mode change.
    page.wait_for_function('''() => {
        const t = document.querySelector('#toast');
        return !t.classList.contains('show') && +getComputedStyle(t).opacity === 0;
    }''')
    last = None
    for _ in range(12):
        page.wait_for_timeout(300)
        data = page.screenshot(caret='hide')
        if data == last:
            output.write_bytes(data)
            return data
        last = data
    raise AssertionError(f'unstable pixels: {output}')


def capture(browser, variant, width, directory, restore):
    # Route the exact two factory files for the browser-only comparison.
    # No synthetic DOM or application state, and no HTTP server.
    ctx = browser.new_context(viewport={'width': width, 'height': 800 if width == 1200 else 900},
                              locale='zh-TW', device_scale_factor=1, offline=True,
                              service_workers='block', accept_downloads=False)
    try:
        errors, requested, shots = [], [], {}
        page = ctx.new_page()
        page.set_default_timeout(7000)
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.on('dialog', lambda d: (errors.append(d.message), d.dismiss()))
        if variant == 'external':
            url = 'https://ekdelta.invalid/app.html'
            files = {f'https://ekdelta.invalid/{name}': DESKTOP / name
                     for name in ('inline-scanner.js', 'app.html')}

            def route_local(route):
                request = route.request
                if request.url in files and request.method == 'GET':
                    requested.append(request.url)
                    route.fulfill(path=files[request.url])
                else:
                    route.abort()
            ctx.route('**/*', route_local)
        else:
            url = ((directory / 'legacy.html') if variant == 'legacy' else ROOT / 'EKdelta_v1.3.2.html').as_uri()
            ctx.route('**/*', lambda r: r.continue_() if r.request.url == url and
                      r.request.is_navigation_request() else r.abort())
        page.goto(url)
        page.wait_for_function("typeof activeFile === 'function' && activeFile()?.builtinKind === 'welcome'")
        if variant == 'external':
            assert requested == [url, 'https://ekdelta.invalid/inline-scanner.js'], requested
        assert page.evaluate("EKInlineSyntax.scan('[中😀](u)').tokens[0].label.value") == '中😀'

        def snap(name):
            key = f'{width}-{name}'
            shots[key] = screenshot(page, directory / f'{variant}-{key}.png')

        def mode(name):
            menu(page, '模式', MODES[name])
            page.wait_for_function(
                "mode => (__CP171__.isIntlMode() ? 'international' : settings.cp170Mode) === mode",
                arg=name)

        print(variant, width, 'initial toolbar', page.evaluate(
            "()=>{const b=document.querySelector('.tb-items');return [b.clientWidth,b.scrollWidth]}"))
        if width == 1200 and restore:
            page.set_viewport_size({'width': 1680, 'height': 800})
            page.wait_for_timeout(650)
            page.set_viewport_size({'width': 1200, 'height': 800})
            page.wait_for_timeout(650)
        print(variant, width, 'captured toolbar', page.evaluate(
            "()=>{const b=document.querySelector('.tb-items');return [b.clientWidth,b.scrollWidth]}"))

        for i, kind in enumerate(BUILTINS):
            if i:
                page.locator('.file-item.builtin').nth(i).click()
                page.wait_for_function('kind => activeFile().builtinKind === kind', arg=kind)
            if i >= 3:
                mode(['twthesis', 'twthesis-en', 'international'][i-3])
            snap(kind)
        # Use the same six built-in files, then an independent synthetic manuscript.
        page.locator('.file-item.builtin').first.click()
        menu(page, '模式', 'Markdown 模式')
        with page.expect_file_chooser() as chooser:
            menu(page, '檔案', '開啟 Markdown')
        chooser.value.set_files({'name': '合成範例.md', 'mimeType': 'text/markdown', 'buffer': DRAFT.encode()})
        page.wait_for_function("activeFile()?.name === '合成範例.md'")
        page.wait_for_timeout(180)
        page.locator('#editor .md-p').filter(has_text='觀察水面').first.click()
        for key in ['End', 'U', 'V']:
            page.keyboard.press(key)
        if restore:
            page.wait_for_timeout(1800)  # compare autosaved state separately
        snap('edit')
        for key in ['Control+/', 'Control+End', 'X', 'X']:
            page.keyboard.press(key)
        if restore:
            page.wait_for_timeout(1800)
        snap('source')
        raw = page.evaluate('srcview.value')
        print(variant, width, 'source:', repr(raw), flush=True)
        if variant != 'legacy':
            assert raw == DRAFT.replace('色。', '色。UV') + 'XX'
        page.keyboard.press('Control+/')
        page.keyboard.press('Control+s')
        mode('twthesis')
        snap('draft-tw')
        mode('international')
        snap('draft-intl')
        assert not errors, errors
        return shots
    finally:
        ctx.close()


def main():
    for family in [socket.AF_INET, socket.AF_INET6]:
        try:
            with socket.socket(family):
                raise SystemExit('Use an offline runner which denies Internet sockets')
        except PermissionError:
            pass
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('shell', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('reference', type=Path, nargs='?')
    parser.add_argument('--restore', action='store_true',
                        help='separate control for bug 20: resize 1200→1680→1200; wait for autosave')
    args = parser.parse_args()
    output = args.output.resolve()
    output.mkdir(exist_ok=False)
    (output / 'legacy.html').write_bytes(subprocess.check_output(
        ['git', 'show', 'v1.3.2-legacy:legacy-1.3.2/desktop/resources/default/app.html'], cwd=ROOT))
    failures = []
    with sync_playwright() as driver:
        browser = driver.chromium.launch(executable_path=str(args.shell.resolve()),
                                         chromium_sandbox=True, headless=True,
                                         args=['--disable-extensions', '--disable-background-networking',
                                               '--disable-component-update', '--disable-sync', '--no-first-run'])
        print('Chromium', browser.version, flush=True)
        try:
            for width in [1440, 1200]:
                old, new, desktop = [capture(browser, v, width, output, args.restore)
                                     for v in ['legacy', 'standalone', 'external']]
                for key, picture in desktop.items():
                    before, paired = diff(old[key], picture), diff(new[key], picture)
                    print(key, 'v1.3.2:', before, 'standalone:', paired, flush=True)
                    if paired or (before and key.split('-', 1)[1] in BUILTINS):
                        failures.append(key)
                if args.reference is not None:
                    refs = {'welcome': '01', 'edit': '05', 'source': '06'} if width == 1440 else {
                        'draft-tw': '07', 'draft-intl': '08', 'welcome': '11' if args.restore else '09'}
                    for name, number in refs.items():
                        ref = next(args.reference.glob(number + '-*.png'))
                        print(ref.name, 'archival:', diff(ref.read_bytes(), desktop[f'{width}-{name}']))
        finally:
            browser.close()
    if failures:
        raise SystemExit('Pixel differences: ' + ', '.join(failures))


if __name__ == '__main__':
    main()
