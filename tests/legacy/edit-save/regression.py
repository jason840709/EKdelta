"""Native-key regressions for #19 and #16. Run offline in a private HOME/TMPDIR."""
import argparse
import hashlib
import socket
from dataclasses import dataclass
from pathlib import Path

from playwright.sync_api import sync_playwright


@dataclass(frozen=True)
class Case:
    name: str
    raw: str
    expected: str
    keys: str = 'xy'
    # Select rendered offsets, not delimiter positions. None = edit table cell.
    span: tuple = (0, 2)
    visible: str = 'AbcB'
    cell: str = ''
    steps: tuple = ()
    neighbor: str = 'D'
    column: int = 0


def cell(name, keys, escaped=None, compact=False, steps=()):
    template = '| A | B |\n| --- | --- |\n' + ('|{}|D|' if compact else '| {} | D |')
    new = '' if keys == 'Backspace' else 'C' + keys
    return Case(name, template.format('C'), template.format(new if escaped is None else escaped),
                keys, None, cell=new, steps=tuple(template.format(x) for x in steps))


def neighboring(name, keys, values, left=False):
    # Preserve uneven padding, alignment tokens, next row, and surrounding prose.
    neighbor = '`x|y`'
    row = '| `x|y`   | {} |' if left else '| {} |   `x|y` |'
    template = ('前言\n\n| H | T |\n| :---- | ---: |\n' + row +
                '\n| 未碰  |  原樣  |\n\n後記')
    steps = tuple(template.format(x) for x in values)
    return Case(name, template.format('C'), steps[-1], keys, None, cell='C'+keys,
                steps=steps, neighbor=neighbor, column=int(left))


CASES = [
    Case('between', 'Q**ab**Z*cd*R', 'Q**a**xy*d*R', span=(2,5), visible='QabZcdR'),
    Case('at-style', 'Q**ab**Z*cd*R', 'Q**a**xy*cd*R', span=(2,4), visible='QabZcdR'),
    Case('cjk', '前**粗體**後', 'xy**體**後', span=(0,2), visible='前粗體後'),
    Case('space-start', 'A**b c**B', 'xy **c**B', span=(0,2), visible='Ab cB'),
    Case('space-end', 'A**b c**B', 'A**b** xy', span=(3,5), visible='Ab cB'),
    Case('bold', 'A**bc**B', 'xy**c**B'),
    Case('reverse', 'A**bc**B', 'xy**c**B', span=(2, 0)),
    Case('italic', 'A*bc*B', 'xy*c*B'),
    Case('both', 'A***bc***B', 'xy***c***B'),
    Case('tail', 'A**bc**B', 'A**b**xy', span=(2, 4)),
    Case('whole', 'A**bc**B', 'xyB', span=(0, 3)),
    cell('tick', '`'),
    cell('slash', '\\'),
    cell('compact', '\\', 'C\\\\', compact=True),
    cell('pipe', '|', r'C\|'),
    cell('slash-pipe', r'\|', r'C\\\|', steps=('C\\', r'C\\\|')),
    cell('code', '`a|b`', steps=('C`', 'C`a', r'C`a\|', r'C`a\|b', 'C`a|b`')),
    neighboring('next-code', '`', (r'C\`',)),
    neighboring('prev-code', '`', (r'C\`',), left=True),
    neighboring('two-codes', '`a|b`', (r'C\`', r'C\`a', r'C\`a\|', r'C\`a\|b', 'C`a|b`')),
    cell('slash-tick', r'\`', r'C\\\`'),
    cell('spaces', ' a  b', steps=('C', 'C a', 'C a', 'C a', 'C a  b')),
    cell('empty', 'Backspace'),
]

# Passive observations; let the application handle every click, selection and edit.
OBSERVE = """() => {
    const log = window.editKeys = [];
    for (const kind of ['beforeinput','input']) document.addEventListener(kind, ev => {
        const s = getSelection();
        log.push({kind, trusted:ev.isTrusted, data:ev.data, selected:s.toString(),
                  backward:!s.isCollapsed && s.anchorNode===s.getRangeAt(0).endContainer &&
                            s.anchorOffset===s.getRangeAt(0).endOffset,
                  model:serialize()});
    }, {capture:kind==='beforeinput', passive:true});
}"""
POINTS = """([from,to,expected]) => {
    const root = editor.querySelector('p.md-p');
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const chars = [], boxes = [];
    for (let n; n=walk.nextNode();) for (let i=0; i<n.length; i++) {
        const r = document.createRange();
        r.setStart(n,i); r.setEnd(n,i+1);
        const b = r.getBoundingClientRect();
        if (!b.width) continue;
        chars.push(n.data[i]); boxes.push(b);
    }
    if (chars.join('')!==expected) throw Error('unexpected paragraph: '+chars.join(''));
    return [from,to].map(i=>{
        const b=boxes[i] || boxes[i-1];
        return [boxes[i] ? b.left+1 : b.right-1, b.top+b.height/2];
    });
}"""
READY = 'name => typeof activeFile==="function" && activeFile()?.name===name'
STATE = """() => {
    const f = activeFile();
    return {raw:f.content, stored:JSON.parse(localStorage.ekdeta).files.find(x=>x.id===f.id)?.content,
            view:settings.srcmode ? srcview.value : serialize()};
}"""


def check(page, url, case, paced, history, errors):
    def equal(label, value, expected):
        if isinstance(value, str):
            value = value.encode()
        if isinstance(expected, str):
            expected = expected.encode()
        if value != expected:
            errors.append(f'{label}: {value!r} != {expected!r}')

    press = page.keyboard.press
    filename = case.name + '.md'
    page.set_default_timeout(7000)
    page.goto(url)
    def open_md(name, data):
        page.locator('#menubar .mb-item').filter(has_text='檔案').first.click()
        with page.expect_file_chooser() as chooser:
            page.locator('.dd-item').filter(has_text='開啟 Markdown').click()
        chooser.value.set_files(dict(name=name, mimeType='text/markdown', buffer=data))
        page.wait_for_function(READY, arg=name)

    open_md(filename, case.raw.encode())
    page.evaluate('document.fonts.ready.then(()=>true)')
    page.wait_for_timeout(180)
    equal('open', page.evaluate(STATE)['raw'], case.raw)
    page.evaluate(OBSERVE)
    if case.span:
        a, b = case.span
        start, end = page.evaluate(POINTS, [a, b, case.visible])
        if not a:
            page.mouse.click(*start)
            if paced:
                page.wait_for_timeout(140)
            for _ in range(b):
                press('Shift+ArrowRight')
        else:
            page.mouse.move(*start)
            page.mouse.down()
            page.mouse.move(*end, steps=6)
            page.mouse.up()
    else:
        press('Control+s')
        page.locator('#editor td').first.click()
        page.locator(f'#editor td[data-r="1"][data-c="{case.column}"]').click()
        press('End')
    if paced:
        page.wait_for_timeout(140)
    if case.keys == 'Backspace':
        press(case.keys)
    else:
        page.keyboard.type(case.keys, delay=75 if paced else 0)
    if history:
        if not case.span:
            press('Escape')
        press('Control+z')
        equal('undo', page.evaluate('serialize()'), case.raw)
        press('Control+Shift+z')
        equal('redo', page.evaluate('serialize()'), case.expected)
    press('Control+/')
    press('Control+s')
    events = page.evaluate('window.editKeys')
    before = [e for e in events if e['kind'] == 'beforeinput']
    inputs = [e for e in events if e['kind'] == 'input']
    equal('trusted', bool(inputs and before and all(e['trusted'] for e in events)), True)
    if case.span and before:
        equal('selection', before[0]['selected'], case.visible[min(a,b):max(a,b)])
        equal('backward', before[0]['backward'], a > b)
    if case.keys != 'Backspace':
        equal('key data', ''.join(e.get('data') or '' for e in inputs), case.keys)
    if case.steps:
        equal('each keystroke', [e['model'] for e in inputs], list(case.steps))
    if inputs:
        equal('model', inputs[-1]['model'], case.expected)
    equal('source', page.evaluate('settings.srcmode ? srcview.value : null'), case.expected)
    for k, value in page.evaluate(STATE).items():
        equal('save.'+k, value, case.expected)
    with page.expect_download() as dl:
        press('Control+Shift+s')
    data = dl.value.path().read_bytes()
    equal('download', data, case.expected)
    page.reload()
    page.wait_for_function(READY, arg=filename)
    for k, value in page.evaluate(STATE).items():
        equal('reload.'+k, value, case.expected)
    if not case.span:
        def check_cells():
            if page.evaluate('settings.srcmode'):
                press('Control+/')
            page.locator('#editor td').first.click()
            cells = [case.cell, case.neighbor]
            equal('reopen cells', page.locator('#editor [data-r="1"]').all_text_contents(),
                  cells[::-1] if case.column else cells)

        check_cells()
        press('Control+s')
        with page.expect_download() as repeat:
            press('Control+Shift+s')
        equal('second download', repeat.value.path().read_bytes(), case.expected)
        open_md('reopened-'+filename, data)
        equal('import bytes', page.evaluate(STATE)['raw'], case.expected)
        check_cells()


def run(browser, url, case, paced, history):
    errors = []
    with browser.new_context(viewport={'width':1280, 'height':900}, locale='zh-TW',
                             offline=True, service_workers='block', permissions=[]) as ctx:
        page = ctx.new_page()
        ctx.on('page', lambda p: (errors.append('popup'), p.close()))
        ctx.route('**/*', lambda route: route.continue_() if route.request.url == url
                  and route.request.frame == page.main_frame and route.request.is_navigation_request()
                  else route.abort())
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('dialog', lambda d: (errors.append('dialog'), d.dismiss()))
        try:
            check(page, url, case, paced, history, errors)
        except Exception as e:
            errors.append(str(e))
    print(case.name, 'paced' if paced else 'fast', 'history' if history else 'direct',
          errors or 'OK', flush=True)
    return not errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('html', type=Path)
    parser.add_argument('shell', type=Path)
    parser.add_argument('--cases', nargs='+', choices=[c.name for c in CASES])
    parser.add_argument('--history', action='store_true')
    parser.add_argument('--speed', choices=['fast', 'paced', 'both'], default='both')
    args = parser.parse_args()
    for family in (socket.AF_INET, socket.AF_INET6):
        try:
            with socket.socket(family):
                raise SystemExit('Require a runner denying Internet sockets')
        except PermissionError:
            pass
    print('build', hashlib.sha256(args.html.read_bytes()).hexdigest(), flush=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=str(args.shell.resolve()),
                                     chromium_sandbox=True, headless=True,
                                     ignore_default_args=['--disable-popup-blocking'],
                                     args=['--disable-extensions','--disable-background-networking',
                                           '--disable-component-update','--disable-sync','--no-first-run'])
        print('Chromium', browser.version, flush=True)
        results = [run(browser, args.html.resolve().as_uri(), c, paced, args.history)
                   for paced in (False, True)
                   if args.speed in ('both', 'paced' if paced else 'fast')
                   for c in CASES if not args.cases or c.name in args.cases]
        browser.close()
    print(sum(results), '/', len(results))
    return 0 if all(results) else 1


if __name__ == '__main__':
    raise SystemExit(main())
