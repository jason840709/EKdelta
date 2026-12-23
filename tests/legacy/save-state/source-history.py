"""Original source textarea: native undo ownership across real document switches."""
import os
from pathlib import Path
import runpy
import socket
import sys

from playwright.sync_api import sync_playwright

suite = runpy.run_path('tests/save-state/regression.py')
open_md, switch, menu, guarded, same, reopen, block_local = (
    suite[k] for k in ('open_md', 'switch', 'menu', 'guarded', 'same', 'reopen', 'block_local'))
A = 'A\r\nxB🧭'
DELETED = 'A\r\nB🧭'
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
        window.sourceNode = srcview;
        window.sourceEvents = [];
        window.detached=0;
        new MutationObserver(xs=>{
            for(const x of xs) if([...x.removedNodes].includes(sourceNode)) detached++;
        }).observe(srcview.parentNode,{childList:true});
        srcview.addEventListener('input',e=>sourceEvents.push([activeFile().name, e.inputType, e.isTrusted]));
    }""")


def same_node(p, count):
    assert p.evaluate('sourceNode===srcview && srcview===document.querySelector("#srcview")')
    assert p.evaluate('detached') == count, p.evaluate('detached')


def cross_red(p):
    # Single LF projection before and after the separate 01.js repair.
    setup(p)
    delete_x(p)
    view(p,B)
    switch(p,'B.md')
    keys(p,'Control+z','Control+s')
    view(p,B)
    same(p, {'B.md':B,'A.md':DELETED})


def cross_full(p):
    setup(p)
    delete_x(p)
    switch(p,'B.md')
    same_node(p, 1)
    view(p,B)
    # The OS/browser's native shortcut is not the only app path.
    keys(p,'Control+z','Control+Shift+z')
    cmd(p,'復原')
    cmd(p,'重做')
    view(p,B)
    assert p.evaluate('sourceEvents') == [['A.md','deleteContentForward',True]]
    keys(p,'Control+End','y')
    view(p,B+'y')
    cmd(p,'復原')
    view(p,B)
    cmd(p,'重做')
    view(p,B+'y')
    keys(p,'Control+z','Control+z')  # B's own undo, then the boundary
    view(p,B)
    keys(p,'Control+Shift+z','Control+Shift+z','Control+s')
    view(p,B+'y')
    assert p.evaluate("""sourceEvents.slice(1).every(([name,type,trusted])=>name==='B.md'&&trusted)""")
    # Real downloads, cold profile reopen of exact payloads, plus localStorage reload.
    expected={'B.md':B+'y','A.md':DELETED}
    same(p,expected)
    for name, text in expected.items():
        switch(p,name)
        with p.expect_download() as event:
            menu(p,'匯出 Markdown（.md）')
        payload = event.value.path().read_bytes()
        assert payload == text.encode(), (name,payload)
        url=p.url
        with p.context.browser.new_context(locale='zh-TW',offline=True,service_workers='block') as trial:
            page=trial.new_page()
            page.set_default_timeout(6000)
            trial.route('**/*', lambda request: request.continue_() if request.request.url==url
                        and request.request.is_navigation_request() and request.request.frame==page.main_frame
                        else request.abort())
            page.goto(url)
            open_md(page,name,payload.decode('utf-8'))
            assert page.evaluate('activeFile().content').encode() == payload
    reopen(p,expected,'A.md')


def same_file(p):
    setup(p)
    delete_x(p)
    view(p,B)
    mode(p, False)
    mode(p, True)
    same_node(p, 0)
    keys(p,'Control+z')
    view(p,A.replace('\r\n','\n'))
    keys(p,'Control+Shift+z')
    view(p,B)
    keys(p,'Control+s')
    reopen(p, {'B.md':B,'A.md':DELETED})


def other_field(p):
    setup(p)
    delete_x(p)
    mode(p,False)
    p.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
    cmd(p,'尋找…')
    inp = p.locator('#fb-input')
    inp.focus()
    p.keyboard.press('n')
    switch(p,'B.md')
    same_node(p,1)
    inp.focus()
    assert inp.input_value() == 'n', inp.input_value()
    p.wait_for_function("document.activeElement.id === 'fb-input' && document.queryCommandEnabled('undo')")
    assert p.evaluate("document.execCommand('undo')")
    assert inp.input_value() == '', inp.input_value()
    assert p.evaluate("document.execCommand('redo')")
    assert inp.input_value() == 'n', inp.input_value()
    view(p,B)


def rejected_snapshot(p):
    setup(p)
    delete_x(p)
    p.evaluate("""() => {
        window.originalCommit=losslessContentForActive;
        losslessContentForActive=function(reason){
            if(reason==='commit')throw Object.assign(new Error('ambiguous edit'),{code:'LL_SELECTION_REQUIRED'});
            return originalCommit(reason);
        };
    }""")
    p.locator('.file-item').filter(has_text='B.md').click()
    assert p.evaluate('activeFile().name') == 'A.md'
    same_node(p,0)
    view(p,B)
    guarded(p)
    p.evaluate('losslessContentForActive=originalCommit')
    p.locator('#srcview').focus()
    keys(p,'Control+z')
    view(p,A.replace('\r\n','\n'))
    keys(p,'Control+Shift+z','Control+s')
    reopen(p, {'B.md':B,'A.md':DELETED})


def rejected_storage(p):
    setup(p)
    block_local(p)
    delete_x(p)
    switch(p,'B.md')
    guarded(p)
    same(p,{'B.md':B,'A.md':A})
    keys(p,'Control+z')
    view(p,B)
    assert p.evaluate("files.find(f=>f.name==='A.md').content") == DELETED
    switch(p,'A.md')
    view(p,B)
    guarded(p)
    p.evaluate('window.blockLocal=false')
    keys(p,'Control+s')
    reopen(p,{'B.md':B,'A.md':DELETED})


def bypass_browser_edit(p):
    setup(p)
    delete_x(p)
    switch(p,'B.md')
    # context-menu/host roles can invoke the browser command without app shortcut routing.
    p.evaluate("srcview.focus(); document.execCommand('undo')")
    view(p,B)
    keys(p,'Control+End','y')
    p.evaluate("document.execCommand('undo')")
    view(p,B)
    p.evaluate("document.execCommand('undo')")
    view(p,B)
    p.evaluate("document.execCommand('redo')")
    view(p,B+'y')


def mixed_native(p):
    raw = '\ufeffA\rx\nB🧭'
    setup(p, raw_a=raw)
    delete_x(p)
    keys(p,'Control+s')
    view(p,B)
    switch(p,'B.md')
    p.evaluate("srcview.focus(); document.execCommand('undo')")
    view(p,B)
    keys(p,'Control+End','q','Control+z','Control+Shift+z')
    view(p,B+'q')
    keys(p,'Control+z')
    p.evaluate("document.execCommand('undo')")
    view(p,B)
    keys(p,'Control+s')
    reopen(p, {'B.md':B,'A.md':raw.replace('x','')},'B.md')


def redo_from_other(p):
    raw_b = 'A\nxB🧭'
    setup(p, raw_b=raw_b)
    delete_x(p)
    keys(p,'Control+z')
    view(p,raw_b)
    switch(p,'B.md')
    same_node(p,1)
    keys(p,'Control+Shift+z')
    cmd(p,'重做')
    p.evaluate("srcview.focus(); document.execCommand('redo')")
    view(p,raw_b)
    keys(p,'Control+s')
    same(p, {'B.md':raw_b,'A.md':A})


def main():
    for family in (socket.AF_INET,socket.AF_INET6):
        try:
            with socket.socket(family):
                raise SystemExit('Run via tests/fast-input/offline.py')
        except PermissionError:
            pass
    shell=Path(os.environ['EKDELTA_CHROMIUM']).resolve()
    runpy.run_path('tests/fast-input/run.py')['check_tools'](shell)
    tests=(cross_red,cross_full,same_file,other_field,rejected_snapshot,rejected_storage,
           bypass_browser_edit,redo_from_other,mixed_native)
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
