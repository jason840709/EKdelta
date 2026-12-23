"""Offline 1.3.2 entry regression. Pass the locally built HTML and Chromium shell.

Use a fresh, private HOME and TMPDIR, with Internet sockets disabled by the
runner. Every case has an empty storage context. No application code is patched.
Exit 1 on any mismatch, including the optional known data-loss cases.
"""
import argparse
import hashlib
import json
from pathlib import Path
import socket
import sys

from playwright.sync_api import sync_playwright

CHAPTER = '# Chapter 1\n\n觀察水面的顏色。\n\n尾頁。'
MIXED = '起\r\n\n觀察水面的顏色。\r\n\n尾頁。'
TABLE = '| A | B |\n| --- | --- |\n| C | D |'
INLINE = {'strong': '**粗體**', 'em': '*斜體*', 'math': '$x^2+1$'}
CORE = [('uv', 1200), ('uv', 1440)] + [(name, 1280) for name in INLINE]
EXTRA = [('history', 1200), ('mixed', 1200), ('select', 1280)]
PROBES = [('rangeX', 1280), ('rangeXY', 1280), ('table', 1280)]


def scenario(name):
    """Return exact file, text at source entry, text after source editing."""
    if name in INLINE:
        raw = '起\n\nLead ' + INLINE[name] + ' 後。'
        mark = ' 後。' if name == 'math' else '體'
        edited = raw.replace(mark, 'z' + mark)
    elif name.startswith('range'):
        raw = 'A**bc**B'
        edited = ('x' if name == 'rangeX' else 'xy') + '**c**B'
    elif name == 'select':
        raw, edited = 'AbcB', 'xcB'
    elif name == 'table':
        raw, edited = TABLE, TABLE.replace('C', 'C`')
    else:
        raw = MIXED if name == 'mixed' else CHAPTER
        edited = raw.replace('色。', '色。UV')
    return raw, edited, edited + ('XX' if name in ('uv', 'mixed') else '')


# Collect trusted events passively. No round-trips to query state between keys.
OBSERVE = r"""() => {
    const events = window.fastInputLog = [];
    for (const kind of ['mouseup','selectionchange','keydown','beforeinput','input','keyup']){
        document.addEventListener(kind, e => {
            const s = getSelection(), node = s.anchorNode;
            const mark = node?.nodeType === 3 ? node.data : node?.nodeName;
            events.push({
                ms: Math.round(performance.now()*10)/10, kind, key: e.key,
                trusted: e.isTrusted, data: e.data, inputType: e.inputType,
                index: activeIndex, local: mathEditEl?.textContent ?? null,
                lock: suppressSel, selected: s.toString(), mark, offset: s.anchorOffset,
                dom: editor.textContent, blocks: blocks.join('\n'), model: serialize(),
                source: settings.srcmode ? srcview.value : null,
                position: settings.srcmode ? srcview.selectionStart : null
            });
        }, {capture: kind !== 'input', passive:true});
    }
}"""
STATE = r"""() => {
    const data = JSON.parse(localStorage.getItem('ekdeta'));
    const f = activeFile();
    return {name:f?.name, raw:f?.content, model:serialize(),
            source:settings.srcmode ? srcview.value : null,
            status:document.querySelector('#save-state').textContent,
            stored:data?.files?.find(x=>x.id===f?.id)?.content ?? null};
}"""
POINT = """([block, offset]) => {
    const root = editor.children[block].querySelector('.md-p');
    const n = document.createTreeWalker(root, NodeFilter.SHOW_TEXT).nextNode();
    const r = document.createRange();
    r.setStart(n, offset); r.setEnd(n, offset+1);
    const b = r.getBoundingClientRect(), a = document.querySelector('#btn-src').getBoundingClientRect();
    return [[b.left+1, b.top+b.height/2], [a.left+a.width/2, a.top+a.height/2]];
}"""


def exercise(page, url, name, width, paced):
    raw, edited, final = scenario(name)
    case = f'{name}{width}-{"paced" if paced else "fast"}'
    filename = case + '.md'
    result = {'case': case, 'name': name, 'raw': raw, 'expected': edited, 'final': final}
    page.set_default_timeout(7000)
    page.goto(url)
    page.locator('#menubar .mb-item').filter(has_text='檔案').first.click()
    with page.expect_file_chooser() as chooser:
        page.locator('.dd-item').filter(has_text='開啟 Markdown').click()
    chooser.value.set_files({'name': filename, 'mimeType': 'text/markdown', 'buffer': raw.encode()})
    ready = 'name => typeof activeFile === "function" && activeFile()?.name === name'
    page.wait_for_function(ready, arg=filename)
    page.evaluate('document.fonts.ready.then(()=>true)')
    page.wait_for_timeout(180)
    result['open'] = page.evaluate(STATE)
    ranges = name.startswith('range') or name == 'select'
    if name == 'table':
        page.keyboard.press('Control+s')
        page.locator('#editor td').first.click()
        cell = page.locator('#editor td[data-r="1"][data-c="0"]')
        cell.wait_for()
        b = cell.bounding_box()
        point = (b['x'] + b['width']/2, b['y'] + b['height']/2)
    else:
        point, button = page.evaluate(POINT, [0 if ranges else 2, 3 if name in INLINE else 0])
    page.evaluate(OBSERVE)

    def press(key):
        if paced:
            page.wait_for_timeout(140)
        page.keyboard.press(key)

    page.mouse.click(*point)
    if ranges:
        if name == 'select':
            press('Shift+ArrowRight')
            press('Shift+ArrowRight')
            press('x')
        else:
            # Select the two rendered glyphs before any delimiter can expand.
            page.keyboard.press('Shift+ArrowRight')
            page.keyboard.press('Shift+ArrowRight')
            page.keyboard.press('x')
        if name == 'rangeXY':
            press('y')
    elif name in INLINE:
        for _ in range(3):
            press('ArrowRight')
        press('z')
    elif name == 'table':
        press('End')
        press('`')
    else:
        press('End')
        press('U')
        press('V')
        if name == 'history':
            press('Control+z')
            press('Control+Shift+z')
    press('Control+/')
    if final != edited:
        press('Control+End')
        press('X')
        press('X')
        if paced:
            page.wait_for_timeout(140)
        page.mouse.click(*button)
    press('Control+s')
    result['save'] = page.evaluate(STATE)
    result['events'] = page.evaluate('window.fastInputLog')
    page.reload()
    page.wait_for_function(ready, arg=filename)
    result['reload'] = page.evaluate(STATE)
    return result


def failures(result):
    events = result['events']
    raw, edited, final = (result[k] for k in ('raw','expected','final'))
    normalized = edited.replace('\r\n', '\n')
    case = result['case']
    local = [e for e in events if e['kind'] == 'input' and e['source'] is None]
    source = [e for e in events if e['source'] is not None]
    text = ''.join(e.get('data') or '' for e in local)
    errors = []
    if result['open']['raw'] != raw:
        errors.append('open')
    if not local or not all(e['trusted'] for e in events) or text != {
            'rangeX': 'x', 'rangeXY': 'xy', 'select': 'x', 'table': '`',
            'strong': 'z', 'em': 'z', 'math': 'z'
    }.get(result['name'], 'UV'):
        errors.append('input')
    if not local or local[-1]['model'] != normalized:
        errors.append('model')
    if case.startswith(('uv', 'mixed', 'history')):
        if len(local) != 2 or local[0]['model'] != normalized.replace('UV', 'U'):
            errors.append('first key')
    if case.startswith(('range','select')):
        before = next((e for e in events if e['kind']=='beforeinput'), {})
        if before.get('selected') != 'Ab':
            errors.append('selection')
    if case.startswith('history'):
        history = [e['model'] for e in events if e['kind']=='keyup' and e.get('key','').lower()=='z']
        if history != [raw, normalized]:
            errors.append('undo/redo')
    if not source or source[0]['source'] != normalized:
        errors.append('switch')
    elif (case.startswith('uv') or result['name'] in INLINE) and source[0]['position'] != (
            normalized.index('V' if case.startswith('uv') else 'z') + 1):
        errors.append('source cursor')
    if final != edited and (not source or source[-1]['source'] != normalized + 'XX'
                            or result['save']['source'] is not None):
        errors.append('source edit/return')
    for step in ('save', 'reload'):
        state = result[step]
        view = state['source'] if state['source'] is not None else state['model']
        if (state['stored'] != final or state['raw'] != final
                or view != final.replace('\r\n', '\n')):
            errors.append(step)
    return errors


def run(browser, url, name, width, paced):
    issues = []
    context = browser.new_context(viewport={'width':width, 'height':900}, locale='zh-TW',
                                  permissions=[], service_workers='block', offline=True,
                                  accept_downloads=False)
    try:
        page = context.new_page()
        context.on('page', lambda other: (issues.append('popup'), other.close()))
        context.route('**/*', lambda route: route.continue_() if route.request.url == url
                      and route.request.frame == page.main_frame and route.request.is_navigation_request()
                      else route.abort())
        page.on('pageerror', lambda e: issues.append(str(e)))
        page.on('dialog', lambda d: (issues.append('dialog'), d.dismiss()))
        page.on('download', lambda d: (issues.append('download'), d.cancel()))
        result = exercise(page, url, name, width, paced)
        result['fail'] = issues + failures(result)
        print(json.dumps(result, ensure_ascii=False, separators=(',',':')), flush=True)
        print(result['case'], result['fail'] or 'OK', file=sys.stderr, flush=True)
        return not result['fail']
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('html', type=Path)
    parser.add_argument('shell', type=Path)
    parser.add_argument('suite', choices=['core', 'extra', 'probes'], default='core', nargs='?')
    args = parser.parse_args()
    for family in (socket.AF_INET, socket.AF_INET6):
        try:
            with socket.socket(family):
                raise SystemExit('Require a runner denying Internet sockets')
        except PermissionError:
            pass
    if not args.html.is_file() or not args.shell.is_file():
        raise SystemExit('Require a local build and a local browser')
    print('build', hashlib.sha256(args.html.read_bytes()).hexdigest(), file=sys.stderr)
    suite = {'core':CORE, 'extra':EXTRA, 'probes':PROBES}[args.suite]
    results = []
    with sync_playwright() as driver:
        browser = driver.chromium.launch(
            executable_path=str(args.shell.resolve()), chromium_sandbox=True, headless=True,
            ignore_default_args=['--disable-popup-blocking'],
            args=['--disable-extensions','--disable-background-networking','--disable-component-update',
                  '--disable-sync','--no-first-run'])
        print('Chromium', browser.version, file=sys.stderr)
        try:
            for paced in (False, True):
                for name, width in suite:
                    results.append(run(browser, args.html.resolve().as_uri(), name, width, paced))
        finally:
            browser.close()
    print(sum(results), '/', len(results), file=sys.stderr)
    return 0 if all(results) else 1


if __name__ == '__main__':
    sys.exit(main())
