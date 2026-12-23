"""Source-mode CR + x + LF, using the original UI and actual downloads."""
import argparse
from hashlib import sha256
from pathlib import Path
import socket
import sys

from playwright.sync_api import sync_playwright


def view(raw):
    return raw.removeprefix('\ufeff').replace('\r\n', '\n').replace('\r', '\n')


def main(html, shell, single, extra, cross_file):
    for family in (socket.AF_INET, socket.AF_INET6):
        try:
            with socket.socket(family):
                raise SystemExit('require OS-level network isolation')
        except PermissionError:
            pass
    print('HTML', sha256(html.read_bytes()).hexdigest())
    url = html.resolve().as_uri()
    failed = []

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=str(shell.resolve()),
                                     chromium_sandbox=True, headless=True,
                                     ignore_default_args=['--disable-popup-blocking'],
                                     args=['--disable-extensions', '--disable-background-networking'])
        print('Chromium', browser.version)

        def import_md(page, name, data):
            page.locator('#menubar .mb-item').filter(has_text='檔案').first.click()
            with page.expect_file_chooser() as chooser:
                page.locator('.dd-item').filter(has_text='開啟 Markdown').click()
            chooser.value.set_files({'name': name, 'mimeType': 'text/markdown', 'buffer': data})
            page.wait_for_function('name => activeFile()?.name===name', arg=name)

        def open_file(name, data):
            ctx = browser.new_context(locale='zh-TW', permissions=[], accept_downloads=True,
                                      offline=True, service_workers='block')
            page = ctx.new_page()
            page.set_default_timeout(7000)
            page.on('pageerror', lambda err: failed.append((name, 'error', str(err))))
            ctx.route('**/*', lambda r: r.continue_() if r.request.url == url and
                      r.request.frame == page.main_frame and r.request.is_navigation_request()
                      else r.abort())
            page.goto(url)
            import_md(page, name, data)
            page.keyboard.press('Control+/')
            page.wait_for_function("settings.srcmode && document.activeElement===srcview")
            return page

        def exercise(count, timing, path="selection"):
            case = f'prefix{count}-{timing}-{path}'
            name = case + '.md'
            raw = '\ufeff' * count + 'A\rx\nB🧭'
            edited = raw.replace('x', '')
            at = view(raw).index('x')
            p = open_file(name, raw.encode())
            press = p.keyboard.press
            p.evaluate("""() => {
                window.seen = [];
                window.stamps = [];
                srcview.addEventListener('input', () => stamps.push([performance.now()]));
                document.addEventListener('keydown', e => {
                    if(e.ctrlKey && e.code==='KeyS' && !e.shiftKey && stamps.at(-1)?.length===1)
                        stamps.at(-1).push(performance.now());
                }, {capture:true, passive:true});
                srcview.addEventListener('input', e => seen.push([e.inputType, e.isTrusted,
                  srcview.value, activeFile().content, srcview.selectionStart, srcview.selectionEnd]));
            }""")

            def check(stage, got, want):
                if got != want:
                    failed.append((case, stage, got, want))

            def save(stage, expected):
                if timing == 'timer':
                    p.wait_for_timeout(150)
                if timing == 'auto':
                    p.wait_for_timeout(1500)
                else:
                    press('Control+s')

                def state():
                    return p.evaluate("""() => {
                      const f = activeFile(), j = JSON.parse(localStorage.getItem('ekdeta'));
                      return [srcview.value, losslessActiveDoc().getNormalizedText(), f.content,
                          j?.files.find(x=>x.id===f.id)?.content, losslessActiveDoc().revision,
                          document.querySelector('#save-state').className];
                    }""")
                first = state()
                t0, t1 = p.evaluate('stamps.at(-1)') if timing != 'auto' else (0, 0)
                if timing == 'immediate':
                    check(stage + '/before90', t1 - t0 < 90, True)
                if timing == 'timer':
                    check(stage + '/after90', t1 - t0 > 90, True)
                check(stage + '/first', first[:4] + first[5:],
                      [view(expected), view(expected), expected, expected, 'saved'])
                press('Control+s')
                second = state()
                check(stage + '/repeat', second, first)
                with p.expect_download() as dl:
                    press('Control+Shift+s')
                data = dl.value.path().read_bytes()
                check(stage + '/download', data.hex(), expected.encode().hex())
                check(stage + '/after', state(), second)
                if single:
                    print(stage, p.evaluate('seen.at(-1)'), first, second, data.hex(), flush=True)
                    print(p.evaluate("""__CP100_TXN_CORE__.log().map(t => [t.source,
                                  t.steps.map(s=>[s.rawStart,s.rawEnd,s.removed,s.insert])])"""))
                mirror = p.evaluate("""async () => {
                    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
                    return [...srcHighlight.children].map(el=>el.textContent).join('\\n');
                }""")
                check(stage + '/mirror', mirror, view(expected))
                cold = open_file(name, data)
                check(stage + '/cold', cold.evaluate('[activeFile().content,srcview.value]'),
                      [expected, view(expected)])
                cold.context.close()

            check('open', p.evaluate('[activeFile().content,srcview.value]'), [raw, view(raw)])
            press('Control+Home')
            for _ in range(at):
                press('ArrowRight')
            target = [at, at+1]
            key, kind = 'Delete', 'deleteContentForward'
            if path == 'backspace':
                press('ArrowRight')
                target = [at+1, at+1]
                key, kind = 'Backspace', 'deleteContentBackward'
            elif path == 'forward':
                target = [at, at]
            else:
                press('Shift+ArrowRight')
            check('target', p.evaluate('[srcview.selectionStart,srcview.selectionEnd]'), target)
            press(key)
            if path == 'switch':
                press('Control+/')
                p.wait_for_function('!settings.srcmode')
                check('rendered', p.evaluate('[serialize(),activeFile().content]'), [view(edited), edited])
                press('Control+/')
                p.wait_for_function("settings.srcmode && document.activeElement===srcview")
                check('re-enter', p.evaluate('[srcview.value,activeFile().content]'), [view(edited), edited])
            elif path == 'type':
                press('y')
                typed = edited.replace('B', 'yB')
                save('typed', typed)
                press('Control+z')
                save('undo-typed', edited)
            if path != 'type':
                save('delete', edited)
            press('Control+z')
            save('undo', raw)
            press('Control+Shift+z')
            save('redo', edited)
            events = p.evaluate('seen')
            if path == 'type':
                check('typing', [event[:3] for event in events[1:3]],
                      [['insertText', True, view(typed)], ['historyUndo', True, view(edited)]])
                events = events[:1] + events[3:]
                press('Control+Shift+z')
                save('redo-typed', typed)
            check('native', [event[:4] for event in events], [
                [kind, True, view(edited), edited],
                ['historyUndo', True, view(raw), raw],
                ['historyRedo', True, view(edited), edited]])
            check('caret', [event[4:] for event in events], [[at, at], target, [at, at]])
            if path != 'type':
                check('versions', p.evaluate('losslessActiveDoc().revision'), 3)
            check('audit', p.evaluate('losslessActiveDoc().validate().errors'), [])
            p.reload()
            p.wait_for_function('name => activeFile()?.name===name', arg=name)
            check('reload', p.evaluate('activeFile().content'), typed if path == 'type' else edited)
            p.context.close()
            print(case, 'FAIL' if any(item[0] in (name, case) for item in failed) else 'OK', flush=True)

        def different_file(own):
            # Two documents share one textarea and happen to project to the
            # same view. A native undo belonging to A must never write B.
            a, b = '\ufeffA\r\nB🧭', 'A\nB🧭'
            p = open_file('A.md', '\ufeffA\rx\nB🧭'.encode())
            press = p.keyboard.press
            for key in ['Control+Home', 'ArrowRight', 'ArrowRight', 'Shift+ArrowRight',
                        'Delete', 'Control+s']:
                press(key)
            assert p.evaluate('activeFile().content') == a
            import_md(p, 'B.md', b.encode())
            p.wait_for_function('settings.srcmode && document.activeElement===srcview')
            press('Control+s')

            def state():
                return p.evaluate("""() => {
                    const files = JSON.parse(localStorage.getItem('ekdeta')).files;
                    return [activeFile().name, activeFile().content,
                        ...['A.md','B.md'].map(name=>files.find(f=>f.name===name)?.content)];
                }""")

            downloads = []
            p.on('download', lambda dl: downloads.append(dl.suggested_filename))
            assert state() == ['B.md', b, a, b]
            assert not failed
            if own:
                press('Control+End')
                press('q')
                for key, text in [(None, b+'q'), ('Control+z', b), ('Control+Shift+z', b+'q'),
                                  ('Control+z', b)]:
                    if key:
                        press(key)
                    p.wait_for_timeout(150)
                    press('Control+s')
                    assert state() == ['B.md', text, a, text] and p.evaluate('srcview.value') == text
                assert not failed
            p.evaluate("""() => {
                window.nativeEvents = [];
                srcview.addEventListener('input', e => nativeEvents.push([e.inputType, e.isTrusted]));
            }""")
            available, allowed = p.evaluate("""[document.queryCommandEnabled('undo'),
                                                  losslessSourceHistoryAllowed('undo')]""")
            print('B own edits', own, 'native undo available', available, 'allowed', allowed)
            assert allowed != available
            press('Control+z')
            assert p.evaluate('[srcview.value,document.activeElement===srcview,nativeEvents]') == [b, True, []]
            assert state() == ['B.md', b, a, b]
            # Also invoke the browser primitive directly, without the
            # application's Ctrl+Z preflight. This is NOT a physical key.
            p.evaluate("document.execCommand('undo')")
            draft = p.evaluate('srcview.value')
            if draft != b:
                assert draft == 'A\nx\nB🧭'
                assert p.evaluate('nativeEvents') == [['historyUndo', True]]
                if own:
                    p.wait_for_timeout(1500)
                    assert state() == ['B.md', b, a, b] and p.evaluate('srcview.value') == draft
                press('Control+s')
                press('Control+Shift+s')
                p.wait_for_timeout(1500)
                print('foreign draft', repr(draft), 'after saves', state(), 'downloads', downloads)
                assert state() == ['B.md', b, a, b]
                assert not downloads
                assert p.evaluate('[srcview.value,document.body.classList.contains("dirty")]') == [draft, True]
                for name, kind, msg in failed:
                    assert kind == 'error' and msg == 'mixed line ending deletion needs an explicit selection'
                    print('REFUSED', name, msg)
                failed.clear()
                press('Control+Shift+z')
                press('Control+s')
                assert p.evaluate('srcview.value') == b and state() == ['B.md', b, a, b]
                print('REFUSED storage; foreign view still visible through direct undo')
                screen = False
            else:
                assert not available and p.evaluate('nativeEvents') == []
                p.wait_for_timeout(1500)
                assert state() == ['B.md', b, a, b]
                assert not p.evaluate('document.body.classList.contains("dirty")')
                screen = True
            expected = b
            if own:
                press('Control+Shift+z')
                press('Control+s')
                expected += 'q'
                assert state() == ['B.md', expected, a, expected]
            with p.expect_download() as dl:
                press('Control+Shift+s')
            data = dl.value.path().read_bytes()
            assert data == expected.encode()
            p.reload()
            p.wait_for_function("activeFile()?.name==='B.md'")
            assert state() == ['B.md', expected, a, expected]
            p.context.close()
            cold = open_file('B.md', data)
            assert cold.evaluate('[activeFile().content,srcview.value]') == [expected, view(expected)]
            cold.context.close()
            assert not failed
            print('B save, reload, download and cold open OK; isolated screen:', screen)
            return screen

        try:
            if cross_file:
                screens = [different_file(False), different_file(True)]
                if not all(screens):
                    failed.append(('B.md', 'native screen not isolated', screens))
            elif single:
                exercise(1, 'immediate')
            elif extra:
                for path in ['type', 'switch', 'forward', 'backspace']:
                    exercise(1, 'immediate', path)
                exercise(0, 'timer', 'backspace')
                exercise(2, 'timer', 'forward')
            else:
                for prefix in [0, 1, 2]:
                    for timing in ['immediate', 'timer', 'auto']:
                        exercise(prefix, timing)
        finally:
            browser.close()
    for row in failed:
        print('FAIL', row)
    return int(bool(failed))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('html', type=Path)
    parser.add_argument('shell', type=Path)
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--single', action='store_true')
    group.add_argument('--extra', action='store_true')
    group.add_argument('--cross-file', action='store_true')
    sys.exit(main(**vars(parser.parse_args())))
