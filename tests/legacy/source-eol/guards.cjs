'use strict';
// Synthetic fixtures for source bridge preconditions. Real browser input is
// verified independently in keys.py; no fake events are sent into that UI.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const code = fs.readFileSync(path.resolve(__dirname, '../../src/scripts/01.js'), 'utf8');
function section(first, last) {
  const a = code.indexOf(first), b = code.indexOf(last, a + first.length);
  assert(a >= 0 && b > a && code.lastIndexOf(first) === a && code.lastIndexOf(last) === b);
  return code.slice(a,b);
}
const script = new vm.Script(section('const activeFile =', '/* CP100B_UNDO_TXN_END */') +
                             section('function markdownCodeSpans(', 'function markdownDirectTokens('));
const original = '\ufeffA\rx\nB🧭';
const project = s => s.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
const del = {inputType:'deleteContentForward'};
function fixture(content = original) {
  const events = {};
  const srcview = {
    value:project(content),
    setSelectionRange(start, end, direction) {
      this.selectionStart = start;
      this.selectionEnd = end;
      this.selectionDirection = direction;
    },
    addEventListener(type, fn) { events[type] = fn; }
  };
  const env = vm.createContext({window:{}, files:[{id:'a',content},{id:'b',content}],
    settings:{srcmode:true}, activeId:'a', clearTimeout, srcview});
  script.runInContext(env, {timeout:1000});
  const doc = env.losslessActiveDoc();
  function before(start = 2, end = 3) {
    srcview.setSelectionRange(start,end,'forward');
    events.beforeinput(del);
  }
  function input(next, event = del) {
    srcview.value = next;
    events.input(event);
  }
  function state() {
    return env.files.map(f=>{
      const d = env.losslessDocForFile(f);
      return [f.content, d.serialize(), d.revision];
    });
  }
  function refuse(label) {
    const initial = state(), draft = srcview.value;
    for (const op of ['save', 'persistent', 'commit', 'source-exit']) {
      assert.throws(()=>env.losslessSyncActiveText(srcview.value,op),
                    e=>e.code==='LL_SELECTION_REQUIRED', label + ' ' + op);
      assert.deepEqual(state(), initial);
      assert.equal(srcview.value, draft);
    }
    console.log('REFUSED', label);
  }
  return {env, doc, srcview, before, input, state, refuse};
}

// Test against literals, not a prediction assembled from the browser's diff.
for (const target of ['x','🥝','e\u0301','ab\r\ncd']) {
  const raw = '\ufeff\ufeffA\r'+target+'\nB🧭', edited = '\ufeff\ufeffA\r\nB🧭';
  const f = fixture(raw);
  const start = 3, end = start + project(target).length;
  f.before(start,end);
  assert.deepEqual([f.srcview.selectionStart,f.srcview.selectionEnd], [start,end+1]);
  let revision = 0;
  for (const [kind,want] of [[del.inputType,edited],['historyUndo',raw],['historyRedo',edited]]) {
    f.input(project(want),{inputType:kind});
    assert.equal(f.doc.serialize(),want);
    assert.equal(f.doc.revision,++revision);
    for (const why of ['save','persistent','commit']) {
      assert.equal(f.env.losslessContentForActive(why),want);
      assert.equal(f.doc.revision,revision);
      assert(f.doc.validate().ok);
    }
    if (kind==='historyUndo')
      assert.deepEqual([f.srcview.selectionStart,f.srcview.selectionEnd],[start,end]);
  }
  console.log('EXACT',JSON.stringify(target));
}

for (const reason of ['no-event','native-mismatch','input-kind','version','file','new-handle']) {
  const f = fixture();
  if (reason!=='no-event') f.before();
  if (reason==='version') {
    f.doc.replaceRawRange(1,2,'A'); // same bytes, different revision
    assert.equal(f.doc.revision,1);
  }
  if (reason==='file') f.env.activeId = 'b';
  if (reason==='new-handle') f.env.losslessDropFile('a');
  const initial = f.state();
  f.input(reason==='native-mismatch'||reason==='no-event' ? 'A\n\nB🧭' : 'A\nB🧭',
          reason==='input-kind' ? {inputType:'insertText'} : del);
  assert.deepEqual(f.state(),initial);
  f.refuse(reason);
  f.input(project(original),{inputType:'historyUndo'});
  assert.equal(f.env.losslessContentForActive('save'),original);
}

for (const reason of ['history-result','history-version']) {
  const f = fixture();
  f.before();
  f.input('A\nB🧭');
  assert.equal(f.doc.serialize(),'\ufeffA\r\nB🧭');
  if (reason==='history-version') f.doc.replaceRawRange(1,2,'A');
  const initial = f.state();
  f.input(reason==='history-result'?'A\nx\nC🧭':project(original),{inputType:'historyUndo'});
  assert.deepEqual(f.state(),initial);
  f.refuse(reason);
}

{
  const {doc} = fixture();
  for (let i=0;i<2;i++)
    assert.throws(()=>doc.syncNormalized('A\n\nB🧭'),e=>e.code==='LL_SELECTION_REQUIRED');
  assert.equal(doc.revision,0);
  assert.equal(doc.serialize(),original);
  console.log('REFUSED unlocated-model');
}

// Even if the host isolates native undo successfully, exercise a foreign
// event against the actual post-input validator. Fixture, not browser input.
for (const own of [false,true]) {
  const f = fixture();
  const b='A\nB🧭', undo={inputType:'historyUndo'}, redo={inputType:'historyRedo'};
  f.before();
  f.input(b);
  assert.equal(f.doc.serialize(),'\ufeffA\r\nB🧭');
  f.env.files[1].content=b;
  f.env.activeId='b';
  const save = () => f.env.losslessContentForActive('save');
  assert.equal(save(),b);
  if (own) {
    f.input(b+'q',{inputType:'insertText'});
    assert.equal(save(),b+'q');
    f.input(b,undo);
    assert.equal(save(),b);
  }
  function allowed(op) {
    f.env.document={activeElement:f.srcview,queryCommandEnabled:()=>true};
    try { return f.env.losslessSourceHistoryAllowed(op); }
    finally { delete f.env.document; }
  }
  assert.equal(allowed('undo'),false);
  const initial=f.state();
  f.input(project(original),undo);
  assert.equal(allowed('redo'),true);
  f.refuse('foreign-history-'+(own?'after-edit':'fresh'));
  assert.deepEqual(f.state(),initial);
  f.input(b,redo);
  assert.equal(save(),b);
  if (own) {
    assert.equal(allowed('redo'),true);
    f.input(b+'q',redo);
    assert.equal(save(),b+'q');
  }
}
