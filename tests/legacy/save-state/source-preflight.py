"""Original source textarea: native undo ownership across real document switches."""
import os
from pathlib import Path
import runpy
import socket
import sys

from playwright.sync_api import sync_playwright

suite = runpy.run_path('tests/save-state/regression.py')
open_md, switch, same = (suite[k] for k in ('open_md', 'switch', 'same'))
A = '\ufeffA\rx\nB🧭'
B = 'A\nB🧭'


def mode(p, source):
    p.keyboard.press('Control+/')
    p.wait_for_function('source => settings.srcmode === source', arg=source)


def delete_x(p):
    p.locator('#srcview').focus()
    for key in ('Control+Home','ArrowRight','ArrowRight','Shift+ArrowRight'):
        p.keyboard.press(key)
    at = p.evaluate('[srcview.selectionStart,srcview.selectionEnd]')
    assert at == [2,3], at
    assert p.evaluate('srcview.value.slice(2,3)') == 'x'
    p.keyboard.press('Delete')


def keys(p, *items):
    for k in items:
        p.keyboard.press(k)


def cmd(p, name):
    p.locator('#menubar .mb-item').filter(has_text='編輯').first.click()
    p.locator('.dd-item').filter(has_text=name).first.click()


def view(p, want):
    state = p.evaluate('srcview.value')
    assert state == want, (state,want)


def setup(p, raw_a=A, raw_b=B):
    open_md(p,'B.md',raw_b)
    open_md(p,'A.md',raw_a)
    mode(p, True)
    p.evaluate("""() => {
        window.sourceEvents = [];
        srcview.addEventListener('input',e=>sourceEvents.push([activeFile().name, e.inputType, e.isTrusted]));
    }""")


def guarded_hook(p):
    setup(p)
    keys(p,'Control+End','y')
    before=p.evaluate('srcview.value')
    p.evaluate("""() => {
        window.called=[];
        window.losslessSourceHistoryAllowed=op=>{ called.push(op); return false; };
    }""")
    keys(p,'Control+z')
    view(p,before)
    assert p.evaluate('called') == ['undo']
    assert p.locator('#toast.show').inner_text() == '這一步屬於其他文件，未套用'
    keys(p,'Control+Shift+z')
    assert p.evaluate('called') == ['undo','redo']
    mode(p,False)
    cmd(p,'尋找…')
    p.locator('#btn-src').click()
    p.wait_for_function('settings.srcmode')
    p.locator('#fb-input').focus()
    p.keyboard.type('x')
    assert p.locator('#fb-input').input_value() == 'x'
    assert p.evaluate("srcRunNativeHistory('undo')")
    assert p.locator('#fb-input').input_value() == ''
    assert p.evaluate('called') == ['undo','redo']


def actual_mixed(p):
    setup(p)
    delete_x(p)
    keys(p,'Control+s')
    view(p,B)
    assert p.evaluate('activeFile().content') == '\ufeffA\r\nB🧭'
    switch(p,'B.md')
    keys(p,'Control+z')
    view(p,B)
    cmd(p,'復原')
    view(p,B)
    keys(p,'Control+Shift+z','Control+s')
    view(p,B)
    same(p, {'B.md':B, 'A.md':'\ufeffA\r\nB🧭'})
    assert p.evaluate("""sourceEvents.every(([name,type])=>name!=='B.md'||!type.startsWith('history'))""")


def main():
    for family in (socket.AF_INET,socket.AF_INET6):
        try:
            with socket.socket(family):
                raise SystemExit('Run via tests/fast-input/offline.py')
        except PermissionError:
            pass
    shell=Path(os.environ['EKDELTA_CHROMIUM']).resolve()
    runpy.run_path('tests/fast-input/run.py')['check_tools'](shell)
    tests=(guarded_hook,actual_mixed)
    selected=sys.argv[1:]
    unknown=set(selected)-{test.__name__ for test in tests}
    if unknown:
        raise SystemExit(f'Unknown cases: {unknown}')
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=str(shell),chromium_sandbox=True,headless=True,
                ignore_default_args=['--disable-popup-blocking'],
                args=['--disable-extensions','--disable-background-networking','--disable-component-update',
                      '--disable-sync','--no-first-run'])
        try:
            results = [suite['run'](browser,test,False) for test in tests if not selected or test.__name__ in selected]
        finally:
            browser.close()
    print(f'{sum(results)}/{len(results)}')
    return 0 if results and all(results) else 1


if __name__=='__main__':
    sys.exit(main())
