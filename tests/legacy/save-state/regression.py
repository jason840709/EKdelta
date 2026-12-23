"""Offline renderer save/close regression. Run inside a private HOME via offline.py."""
import os
from pathlib import Path
import runpy
import socket
import sys
import traceback

from playwright.sync_api import sync_playwright

HTML = Path('EKdelta_v1.3.2.html').resolve(strict=True)
UNLOAD = "() => !window.dispatchEvent(new Event('beforeunload',{cancelable:true}))"
UNLOADED = "() => window.dispatchEvent(new Event('beforeunload',{cancelable:true}))"
A = '\ufeff稿件\r\n\n尾。'
B = '另一份稿\n\n收尾。'
READY = 'name => typeof activeFile === "function" && activeFile()?.name === name'
STATE = """() => ({
    name:activeFile().name,
    model:settings.srcmode ? srcview.value : serialize(),
    stored:JSON.parse(localStorage.getItem('ekdeta'))?.files,
    status:document.querySelector('#save-state').textContent,
    dirty:document.body.classList.contains('dirty'),
    toast:document.querySelector('#toast.show')?.textContent
})"""


def menu(page, text, choose=False):
    page.locator('#menubar .mb-item').filter(has_text='檔案').first.click()
    item = page.locator('.dd-item').filter(has_text=text)
    if choose:
        with page.expect_file_chooser() as chooser:
            item.click()
        return chooser.value
    item.click()


def open_md(page, name='A.md', raw=A):
    menu(page, '開啟 Markdown', choose=True).set_files(
        {'name': name, 'mimeType': 'text/markdown', 'buffer': raw.encode()})
    page.wait_for_function(READY, arg=name)


def append(page, text):
    if not page.evaluate('settings.srcmode'):
        page.keyboard.press('Control+/')
    page.locator('#srcview').focus()
    page.keyboard.press('Control+End')
    page.keyboard.type(text)


def block_local(page):
    page.evaluate("""() => {
        window.blockLocal=true;
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function(k,v) {
            if(window.blockLocal && k==='ekdeta')throw new DOMException('Denied','SecurityError');
            return write.call(this,k,v);
        };
    }""")


def reject(page):
    open_md(page)
    block_local(page)
    append(page, 'x')
    page.keyboard.press('Control+s')
    state = page.evaluate(STATE)
    assert state['stored'][0]['content'] == A and state['dirty'], state
    guarded(page)
    page.evaluate("window.blockLocal=false")
    append(page,'y')
    page.keyboard.press('Control+s')
    reopen(page, {'A.md':A+'xy'})


def waiting(page):
    open_md(page)
    page.keyboard.press('Control+/')
    clean(page)
    page.evaluate("""() => {
        window.storage = {set:() => new Promise(resolve => window.finish=resolve)};
    }""")
    append(page, 'x')
    page.keyboard.press('Control+s')
    page.wait_for_function('!!window.finish')
    state = page.evaluate(STATE)
    assert state['dirty'], state
    guarded(page)
    append(page, 'y')
    page.evaluate('finish(true)')
    guarded(page)
    page.evaluate('delete window.storage')
    page.keyboard.press('Control+s')
    reopen(page, {'A.md':A+'xy'})


def denied_close(page):
    open_md(page)
    append(page, 'x')
    page.evaluate("dirHandle = {queryPermission:async ()=>'denied'}")
    menu(page, '關閉此檔案')
    state = page.evaluate(STATE)
    assert state['name'] == 'A.md' and state['dirty'], {**state, 'model':state['model'][:12]}
    with page.expect_event('dialog'):
        page.close(run_before_unload=True)
    assert page.evaluate('activeFile().name') == 'A.md'


def switch(page, name):
    page.locator('.file-item').filter(has_text=name).click()
    page.wait_for_function(READY, arg=name)


def clean(page):
    page.wait_for_function("document.querySelector('#save-state').className === 'saved'")
    assert not page.evaluate(UNLOAD), page.evaluate(STATE)


def same(page, expected):
    state = page.evaluate(STATE)
    stored = [(f['name'], f['content'].encode()) for f in state['stored']]
    assert stored == [(k, v.encode()) for k, v in expected.items()], state


def reopen(page, expected, name='A.md'):
    clean(page)
    page.reload()
    page.wait_for_function(READY, arg=name)
    same(page, expected)
    for key in reversed(expected):
        switch(page, key)
        assert page.evaluate('activeFile().content').encode() == expected[key].encode()
    clean(page)


def guarded(page):
    state = page.evaluate(STATE)
    assert state['dirty'] and state['status'] != '已儲存', state
    assert '已儲存' not in (state['toast'] or ''), state
    assert page.evaluate(UNLOAD), state


def denied_switch(page):
    open_md(page)
    open_md(page,'B.md',B)
    switch(page,'A.md')
    block_local(page)
    append(page, 'a')
    switch(page,'B.md')
    guarded(page)
    append(page, 'b')
    page.locator('.file-item.builtin').first.click()
    guarded(page)
    same(page, {'A.md':A, 'B.md':B})
    page.evaluate('window.blockLocal=false')
    switch(page,'A.md')
    page.keyboard.press('Control+s')
    reopen(page, {'A.md':A+'a', 'B.md':B+'b'})


def quota_auto(page):
    open_md(page)
    # Actual Chromium quota, not a mock. Fill to within 32 code units.
    result = page.evaluate("""() => {
        let count=0, failure='';
        for(let step=5242880;step>=16;step=Math.floor(step/2)){
            try{ localStorage.setItem('fill','a'.repeat(count+step)); count+=step; }
            catch(err){ failure=err.name; }
        }
        return failure;
    }""")
    assert result == 'QuotaExceededError', result
    append(page, 'x'*48)
    page.wait_for_function("document.querySelector('#save-state').textContent.includes('失敗')")
    guarded(page)
    same(page, {'A.md': A})
    page.evaluate("localStorage.removeItem('fill')")
    append(page, 'y')
    clean(page)
    reopen(page, {'A.md':A+'x'*48+'y'})


def storage_queue(page):
    open_md(page)
    page.keyboard.press('Control+/')
    clean(page)
    page.evaluate("""() => {
        window.calls = []; window.receipts = [];
        window.storage = {set: async (k,v) => {
            calls.push(JSON.parse(v).files.map(f=>f.content));
            if (calls.length === 1) await new Promise(r => window.release=r);
            receipts.push(v);
            return {value:v};
        }, get: async k => ({value:receipts.at(-1)})};
    }""")
    append(page, 'a')
    page.keyboard.press('Control+s')
    page.wait_for_function('!!window.release')
    append(page, 'b')
    guarded(page)
    page.keyboard.press('Control+s')
    assert page.evaluate('calls') == [[A+'a']], page.evaluate('calls')
    page.evaluate('release()')
    clean(page)
    assert page.evaluate('receipts.map(s=>JSON.parse(s).files[0].content)') == [A+'a', A+'ab']
    reopen(page, {'A.md':A+'ab'})


def stale_storage(page):
    open_md(page)
    page.keyboard.press('Control+/')
    clean(page)
    page.evaluate("""() => {
        const prior = localStorage.getItem('ekdeta');
        sessionStorage.setItem('prior',prior);
        window.storage = {set:async()=>{throw new Error('offline')},get:async()=>({value:prior})};
    }""")
    append(page, 'x')
    page.keyboard.press('Control+s')
    page.wait_for_function("document.querySelector('#save-state').textContent.includes('失敗')")
    guarded(page)
    same(page, {'A.md':A+'x'})
    # Simulate a stale artifact at startup. The failed save is deliberately
    # abandoned here (not an implicit reload by the application).
    page.add_init_script("""window.storage={get:async()=>({value:sessionStorage.getItem('prior')})}""")
    page.reload()
    page.wait_for_function(READY, arg='A.md')
    assert page.evaluate('activeFile().content') == A+'x'


def linked(page):
    assert page.evaluate("""async () => {
        const root = await navigator.storage.getDirectory();
        window.showDirectoryPicker = async () => root;
        return linkFolder();
    }""")


def verify_folder(page, expected, included=None):
    for name, text in expected.items():
        data = page.evaluate("""async name => {
            const root=await navigator.storage.getDirectory();
            const file=await (await root.getFileHandle(name)).getFile();
            return [...new Uint8Array(await file.arrayBuffer())];
        }""", name)
        assert bytes(data) == text.encode(), (name, bytes(data))
    snapshot = page.evaluate("""async () => {
        const root=await navigator.storage.getDirectory();
        return JSON.parse(await (await (await root.getFileHandle('ekdeta-data.json')).getFile()).text());
    }""")
    assert {f['name']:f['content'] for f in snapshot['files']} == (
        expected if included is None else included), snapshot['files']


def folder_io(page):
    open_md(page)
    linked(page)
    append(page, 'x')
    page.keyboard.press('Control+s')
    clean(page)
    verify_folder(page, {'A.md':A+'x'})
    append(page, 'y')
    clean(page)
    verify_folder(page, {'A.md':A+'xy'})
    reopen(page, {'A.md':A+'xy'})
    assert page.evaluate('!!dirHandle')
    append(page, 'z')
    menu(page, '關閉此檔案')
    page.wait_for_function("!files.some(f=>f.name==='A.md')")
    page.wait_for_function(UNLOADED)
    same(page, {})
    verify_folder(page, {'A.md':A+'xyz'}, {})


def fault(page, stage):
    page.keyboard.press('Control+/')
    clean(page)
    # Intercept one DOM API at a time; unmodified stages still use OPFS.
    page.evaluate("""stage => {
        window.faultStage = stage;
        window.aborts = 0; window.finished = false;
        const F = FileSystemFileHandle.prototype;
        const create = F.createWritable;
        F.createWritable = async function(...args){
            const file = this;
            const sink = await create.apply(file,args);
            return {
                async write(data){
                    if (faultStage === 'write') throw new Error('write');
                    if (faultStage === 'json' && file.name.endsWith('.json')) throw new Error('json');
                    if (faultStage === 'delay' && file.name === 'A.md'){
                        window.faultStage = '';
                        await new Promise(r => window.release=r);
                    }
                    if (faultStage === 'mismatch' && file.name === 'A.md') return sink.write('wrong');
                    return sink.write(data);
                },
                async close(){
                    if (faultStage === 'close') throw new Error('close');
                    await sink.close();
                    if (file.name === 'ekdeta-data.json') window.finished = true;
                },
                async abort(){ ++window.aborts; return sink.abort(); }
            };
        };
    }""", stage)


def failed_folder(page):
    open_md(page)
    linked(page)
    fault(page, 'write')
    expected = A
    for count, stage in enumerate(('write','close','json'),1):
        page.evaluate('s=>window.faultStage=s', stage)
        append(page, 'x')
        expected += 'x'
        menu(page, '關閉此檔案')
        page.wait_for_function("document.querySelector('#save-state').textContent.includes('資料夾失敗')")
        guarded(page)
        assert page.evaluate('window.aborts') == count
        assert page.evaluate('activeFile().name') == 'A.md'
        same(page, {'A.md':expected})
        if stage != 'json':
            verify_folder(page, {'A.md':A})
    page.evaluate("window.faultStage=''")
    append(page, 'y')
    page.keyboard.press('Control+s')
    clean(page)
    verify_folder(page, {'A.md':expected+'y'})
    reopen(page, {'A.md':expected+'y'})


def failed_app(page):
    open_md(page)
    linked(page)
    block_local(page)
    append(page, 'x')
    menu(page, '關閉此檔案')
    page.wait_for_function("document.querySelector('#save-state').textContent.includes('資料夾完成')")
    guarded(page)
    same(page, {'A.md':A})
    verify_folder(page, {'A.md':A+'x'})
    page.evaluate("window.blockLocal=false")
    append(page, 'y')
    page.keyboard.press('Control+s')
    clean(page)
    verify_folder(page, {'A.md':A+'xy'})
    reopen(page, {'A.md':A+'xy'})


def late_close(page):
    open_md(page)
    linked(page)
    fault(page, 'delay')
    append(page, 'x')
    menu(page, '關閉此檔案')
    page.wait_for_function('!!window.release')
    guarded(page)
    append(page, 'y')
    page.evaluate('release()')
    page.wait_for_function('window.finished')
    verify_folder(page, {'A.md':A+'x'})
    guarded(page)
    assert page.evaluate('activeFile().name') == 'A.md'
    clean(page)  # automatic retry after the y
    verify_folder(page, {'A.md':A+'xy'})
    reopen(page, {'A.md':A+'xy'})


def two_docs(page):
    open_md(page)
    open_md(page,'B.md',B)
    switch(page,'A.md')
    linked(page)
    fault(page,'delay')
    append(page,'a')
    page.keyboard.press('Control+s')
    page.wait_for_function('!!window.release')
    switch(page,'B.md')
    append(page,'b')
    page.evaluate('release()')
    guarded(page)
    assert page.evaluate('activeFile().name') == 'B.md'
    page.keyboard.press('Control+s')
    clean(page)
    expected = {'A.md':A+'a', 'B.md':B+'b'}
    verify_folder(page,expected)
    reopen(page,expected,'B.md')
    verify_folder(page,expected)


def mismatch(page):
    open_md(page)
    linked(page)
    fault(page,'mismatch')
    append(page,'x')
    menu(page, '關閉此檔案')
    page.wait_for_function("document.querySelector('#save-state').textContent.includes('資料夾失敗')")
    guarded(page)
    assert page.evaluate('activeFile().name') == 'A.md'
    same(page, {'A.md':A+'x'})
    verify_folder(page, {'A.md':'wrong'}, {'A.md':A})
    page.evaluate("window.faultStage=''")
    append(page,'y')
    page.keyboard.press('Control+s')
    clean(page)
    verify_folder(page, {'A.md':A+'xy'})


def inactive_close(page):
    open_md(page)
    open_md(page,'B.md',B)
    linked(page)
    append(page,'x')
    row = page.locator('.file-item').filter(has_text='A.md')
    row.hover()
    row.locator('.fi-x').click()
    page.wait_for_function("!files.some(f=>f.name==='A.md')")
    clean(page)
    verify_folder(page, {'A.md':A, 'B.md':B+'x'}, {'B.md':B+'x'})
    reopen(page, {'B.md':B+'x'}, 'B.md')


def late_load(page):
    open_md(page)
    page.keyboard.press('Control+/')
    linked(page)
    page.evaluate("""() => {
        const F = FileSystemFileHandle.prototype;
        const original = F.getFile;
        F.getFile = async function(...args){
            const file = await original.apply(this,args);
            const old = await file.text();
            F.getFile = original;
            await new Promise(r => window.release=r);
            return new File([old],file.name);
        };
        window.loading = loadFromFolder();
    }""")
    page.wait_for_function('!!window.release')
    append(page,'y')
    page.evaluate('release(); loading')
    guarded(page)
    assert page.evaluate('srcview.value.endsWith("y")')
    page.keyboard.press('Control+s')
    clean(page)
    verify_folder(page, {'A.md':A+'y'})


def snapshot_refusal(page):
    open_md(page)
    page.keyboard.press('Control+/')
    linked(page)
    page.evaluate("""() => {
        const original = losslessContentForActive;
        window.refuse = true;
        losslessContentForActive = function(reason){
            if (window.refuse && ['persistent','commit','save'].includes(reason))
                throw Object.assign(new Error('ambiguous edit'), {code:'LL_SELECTION_REQUIRED'});
            return original(reason);
        };
    }""")
    append(page,'x')
    page.keyboard.press('Control+s')
    guarded(page)
    menu(page, '關閉此檔案')
    guarded(page)
    assert page.evaluate('activeFile().name') == 'A.md'
    same(page, {'A.md':A})
    verify_folder(page, {'A.md':A})
    page.evaluate('window.refuse = false')
    append(page, 'y')
    page.keyboard.press('Control+s')
    clean(page)
    verify_folder(page, {'A.md':A+'xy'})
    reopen(page, {'A.md':A+'xy'})


def collision(page):
    open_md(page)
    linked(page)
    open_md(page,'a.md',B)
    page.wait_for_function("document.querySelector('#save-state').textContent.includes('資料夾失敗')")
    guarded(page)
    menu(page, '關閉此檔案')
    guarded(page)
    same(page, {'A.md':A, 'a.md':B})
    verify_folder(page, {'A.md':A})


def composing(page):
    open_md(page)
    append(page,'x')
    page.locator('#srcview').dispatch_event('compositionstart')
    page.keyboard.press('Control+/')
    assert page.evaluate('settings.srcmode')
    menu(page, '關閉此檔案')
    assert not page.locator('#cf-save').is_visible()
    page.locator('.file-item.builtin').first.click()
    page.keyboard.press('Control+s')
    guarded(page)
    same(page, {'A.md':A})
    page.locator('#srcview').dispatch_event('compositionend')
    append(page, 'y')
    page.keyboard.press('Control+s')
    reopen(page, {'A.md':A+'xy'})


def builtins(page):
    before = page.evaluate('activeFile().content')
    append(page,'z')
    page.keyboard.press('Control+s')
    assert page.evaluate("document.querySelector('#save-state').textContent") == '暫時修改'
    same(page, {})
    open_md(page)
    page.locator('.file-item.builtin').first.click()
    assert page.evaluate('activeFile().content') == before
    assert page.locator('.file-item.builtin').count() == 6
    same(page, {'A.md':A})


def unlinked_close(page):
    open_md(page)
    append(page,'x')
    menu(page, '關閉此檔案')
    page.locator('#cf-cancel').click()
    assert page.evaluate('activeFile().name') == 'A.md'
    page.evaluate("""() => {
        const original=HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click=function(){
            if(this.download){HTMLAnchorElement.prototype.click=original; throw new Error('blocked');}
            original.call(this);
        }
    }""")
    menu(page, '關閉此檔案')
    page.locator('#cf-save').click()
    assert page.evaluate('activeFile().name') == 'A.md'
    append(page,'y')
    menu(page, '關閉此檔案')
    with page.expect_download() as event:
        page.locator('#cf-save').click()
    assert event.value.path().read_bytes() == (A+'xy').encode()
    assert page.evaluate('activeFile().name') == 'A.md'
    page.get_by_text('已確認下載完成，關閉', exact=True).click()
    same(page, {})
    open_md(page,'B.md',B)
    menu(page, '關閉此檔案')
    page.locator('#cf-discard').click()
    same(page, {})
    open_md(page,'empty.md','')
    menu(page, '關閉此檔案')
    same(page, {})


def run(browser, test, opfs):
    url = 'https://ekdelta.invalid/' if opfs else HTML.as_uri()
    issues = []
    ctx = browser.new_context(locale='zh-TW', permissions=[], service_workers='block',
                              offline=True, accept_downloads=True, viewport={'width':1280, 'height':900})
    try:
        page = ctx.new_page()
        page.set_default_timeout(6000)
        ctx.route('**/*', lambda route: (route.fulfill(path=HTML) if opfs else route.continue_())
                  if route.request.url == url
                  and route.request.frame == page.main_frame and route.request.is_navigation_request()
                  else route.abort())
        ctx.on('page', lambda other: (issues.append('popup'), other.close()))
        page.on('pageerror', lambda exc: issues.append(str(exc)))
        prompts = []
        def handle(dlg):
            prompts.append(dlg.type)
            if test is stale_storage and dlg.type == 'beforeunload':
                dlg.accept()  # explicit one-time abandonment in this case only
            else:
                dlg.dismiss()
        page.on('dialog', handle)
        page.goto(url)
        page.wait_for_function('typeof activeFile === "function" && !!activeFile()')
        test(page)
        assert prompts == (['beforeunload'] if test in (stale_storage, denied_close) else []), prompts
        assert not issues, issues
        print('PASS', test.__name__, flush=True)
        return True
    except Exception:
        print('FAIL', test.__name__, issues, flush=True)
        traceback.print_exc()
        return False
    finally:
        ctx.close()


def main():
    for family in (socket.AF_INET, socket.AF_INET6):
        try:
            with socket.socket(family):
                raise SystemExit('Run via tests/fast-input/offline.py')
        except PermissionError:
            pass
    browser_path = Path(os.environ['EKDELTA_CHROMIUM']).resolve()
    runpy.run_path('tests/fast-input/run.py')['check_tools'](browser_path)
    tests = [reject, waiting, denied_close, denied_switch, quota_auto, storage_queue,
             stale_storage, composing, builtins, unlinked_close]
    opfs_tests = [folder_io, failed_folder, failed_app, late_close, two_docs, collision,
                  mismatch, inactive_close, late_load, snapshot_refusal]
    unknown = set(sys.argv[1:]) - {test.__name__ for test in tests+opfs_tests}
    if unknown:
        raise SystemExit(f'Unknown cases: {unknown}')
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=str(browser_path), chromium_sandbox=True,
                                     ignore_default_args=['--disable-popup-blocking'], headless=True,
                                     args=['--disable-extensions','--disable-background-networking',
                                           '--disable-component-update','--disable-sync','--no-first-run'])
        print('Chromium', browser.version)
        results = [run(browser, test, test in opfs_tests) for test in tests+opfs_tests
                   if len(sys.argv)==1 or test.__name__ in sys.argv[1:]]
        browser.close()
    print(f'{sum(results)}/{len(results)}')
    return 0 if results and all(results) else 1


if __name__ == '__main__':
    sys.exit(main())
