'use strict';

// The host only receives a TeX string and file *contents*, never host paths,
// command-line switches, environment, bundle locations or output destinations.
const fs = require('node:fs/promises');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const path = require('node:path');
const os = require('node:os');

const MB = 1024 * 1024;
const HASH = {
  'files.lock.tsv': '502df548a60828ce3b74543be525357049540fe6c363a8bccd4297fd2422fe93',
  'tectonic': 'a98aa59ad5c1df39a6c9e56cbfc5088f2b11d6c179c0130b97998e4bd46a46da',
  'limit': '6dd6986f9068d4fa588b05695f459a93214dbc119fa428366e9bac061db0a46f',
  'fonts.conf': '3b225b4bc252706b62d347ae295576e51ae6798363b94f198f25ddd21c1ab161'
};

const FORMAT = '965b06e5a8510656f16f35eb618875a6e13c21afa6b52ff584d7d0072e88e1a7';
const CACHE_FILE = HASH['files.lock.tsv'] + '-latex-33.fmt';

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function checkedJob({ mainTex, files }) {
  if (typeof mainTex !== 'string' || !mainTex.trim() || !Array.isArray(files) ||
      files.length > 128 || Buffer.byteLength(mainTex) > 8 * MB)
    throw Error('稿件格式不符或超過上限（TeX 8 MiB、128 個附件）。');
  let total = 0;
  const inputs = new Map([['main.tex', mainTex]]);
  for (const file of files) {
    const name = file.path;
    if (typeof name !== 'string' || name.length > 240 ||
        !/^[A-Za-z0-9_.\/-]+\.(?:pdf|png|jpe?g|bib)$/.test(name) ||
        name.split('/').some(p => !p || p.startsWith('.')) ||
        inputs.has(name) || /^(main\.pdf|mainNotes\.bib)$/.test(name))
      throw Error('附件路徑不合法、名稱重複或不支援此格式。');
    if (!(file.bytes instanceof Uint8Array) || !file.bytes.length ||
        (total += file.bytes.length) > 32 * MB) throw Error('附件沒有內容或超過 32 MiB。');
    inputs.set(name, Buffer.from(file.bytes));
  }
  return inputs;
}

async function fileAt(name, limit, hash) {
  const stat = await fs.lstat(name);
  if (!stat.isFile() || stat.size > limit) throw Error('檔案格式或大小異常：' + path.basename(name));
  const bytes = await fs.readFile(name);
  if (hash && digest(bytes) !== hash) throw Error('檔案校驗不符：' + path.basename(name));
  return bytes;
}

async function verify(root, signal) {
  const tex = path.join(root, 'tex');
  try {
    if (!(await fs.lstat(root)).isDirectory() || !(await fs.lstat(tex)).isDirectory())
      throw Error('請使用實體目錄。');
    const names = new Set(await fs.readdir(tex));
    if (!names.has('revtex4-2.cls')) throw Error('缺少 revtex4-2.cls。');
    for (const name of ['tectonic', 'limit', 'fonts.conf'])
      await fileAt(path.join(root, name), 32 * MB, HASH[name]);
    const index = HASH['files.lock.tsv'];
    const rows = (await fileAt(path.join(root, 'files.lock.tsv'), MB, index))
      .toString().trim().split('\n').slice(1);
    await fileAt(path.join(tex, 'SHA256SUM'), 64, digest(index));
    names.delete('SHA256SUM');
    for (const row of rows) {
      signal.throwIfAborted();
      const [name, size, hash] = row.split('\t');
      if (!names.delete(name)) throw Error('缺少 ' + name);
      await fileAt(path.join(tex, name), Number(size), hash);
    }
    if (names.size) throw Error('套件目錄有額外檔案。');
  } catch (e) {
    signal.throwIfAborted();
    throw Error('請修復內附 Tectonic / REVTeX 4.2 套件。' +
      (e.code ? '缺少或無法讀取 ' + path.basename(e.path || 'journal') : e.message));
  }
}

function run(root, work, signal, preparing = false) {
  const args = ['--unshare-user', '--disable-userns', '--unshare-ipc', '--unshare-pid',
    '--unshare-uts', '--new-session', '--die-with-parent', '--cap-drop', 'ALL',
    '--clearenv', '--size', String(128 * MB), '--tmpfs', '/work', '--chdir', '/work',
    '--dir', '/work/fcache', '--dir', '/empty', '--ro-bind', path.join(work, 'in'), '/in'];
  for (const f of ['limit', 'fonts.conf', 'tex', 'tectonic'])
    args.push('--ro-bind', path.join(root, f), '/' + f);
  for (const f of ['main.pdf', 'main.log', 'main.blg'])
    args.push('--bind', path.join(work, f), '/out/' + f);
  if (preparing) {
    // Installer only: the contents of /in are a fixed, trusted text below.
    args.push('--bind', path.join(work, 'seed'), '/work/cache');
  } else {
    args.push('--ro-bind', path.join(root, 'latex.fmt'), '/work/cache/tectonic/formats/' + CACHE_FILE);
  }
  args.push('--remount-ro', '/', '/limit');
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    // No shell. No host device, /proc or libraries. The static launcher installs
    // unconditional network and subprocess restrictions *before* reading input.
    const child = spawn('/usr/bin/bwrap', args, {
      cwd: work, env: {}, stdio: ['ignore', 'pipe', 'pipe']
    });
    const kill = () => child.kill('SIGKILL');
    const timer = setTimeout(kill, 45000);
    signal.addEventListener('abort', kill, { once: true });
    let log = '', size = 0;
    const collect = b => {
      if ((size += b.length) > 256 * 1024) kill();
      else log += b.toString();
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.once('error', () => reject(Error('無法啟動 bubblewrap，拒絕在未隔離環境編譯。')));
    child.once('close', (code, sig) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', kill);
      if (signal.aborted) reject(signal.reason);
      else if (sig || size > 256 * 1024) reject(Error('編譯超過資源限制或程序中斷。'));
      else if (code === 125 || /^bwrap:/m.test(log))
        reject(Error('隔離環境啟動失敗，已停止編譯。\n' + log));
      else resolve({ code, log });
    });
  });
}

async function compile(root, job, signal) {
  const files = checkedJob(job);
  return processFiles(root, files, signal, false);
}

async function processFiles(root, files, signal, preparing) {
  await verify(root, signal);
  if (!preparing) {
    try { await fileAt(path.join(root, 'latex.fmt'), 32 * MB, FORMAT); }
    catch (_) { throw Error('缺少或損毀的 latex.fmt，請修復隨附排版資源。'); }
  }
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'ekdelta-journal-'));
  try {
    for (const [name, data] of files) {
      signal.throwIfAborted();
      const target = path.join(work, 'in', name);
      await fs.mkdir(path.dirname(target), { mode: 0o700, recursive: true });
      await fs.writeFile(target, data, { mode: 0o600, flag: 'wx' });
    }
    for (const name of ['main.pdf', 'main.log', 'main.blg'])
      await fs.writeFile(path.join(work, name), '', { mode: 0o600, flag: 'wx' });

    if (preparing) await fs.mkdir(path.join(work, 'seed'), { mode: 0o700 });
    const { code, log: output } = await run(root, work, signal, preparing);
    if (preparing) {
      if (code !== 0) throw Error('製作排版格式失敗：' + output);
      const fmt = await fileAt(path.join(work, 'seed/tectonic/formats', CACHE_FILE), 32 * MB, FORMAT);
      await fs.writeFile(path.join(root, 'latex.fmt'), fmt, { flag: 'wx', mode: 0o400 });
      return;
    }
    const log = (await fileAt(path.join(work, 'main.log'), 2 * MB)).toString();
    const bib = (await fileAt(path.join(work, 'main.blg'), MB)).toString();
    const pdf = await fileAt(path.join(work, 'main.pdf'), 32 * MB);
    signal.throwIfAborted();
    const error = /^!|Missing character:|(?:Citation|Reference).*undefined|undefined (?:references|citations)|multiply defined|Rerun to get|Label\(s\) may have changed/im.test(log);
    const reason = output.match(/^error:.*$/im) || bib.match(/^I couldn't open .*$/m) ||
      log.match(/^.*(?:Missing character:|undefined|multiply defined).*$/im);
    const ok = code === 0 && !error && /Document Class: revtex4-2 .*4\.2f/.test(log) &&
      !/error message/i.test(bib) && !/^error:/im.test(output) &&
      pdf.subarray(0, 5).toString() === '%PDF-' && pdf.subarray(-16).toString().trimEnd().endsWith('%%EOF');
    return { ok, pdf: ok ? new Uint8Array(pdf) : null, exitCode: ok ? 0 : code || 1,
      log: ok ? log : [log, bib, output, reason ? reason[0] : '請檢查編譯錯誤、字型、套件、圖片與引用。'].join('\n') };
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
}

// At most one child. Replacement after cancellation waits for cleanup, without
// permitting a queue of large IPC requests to accumulate.
function install(ipc, directory, windowContents, url) {
  let active = null, previous = Promise.resolve();
  function trusted(event) {
    const wc = windowContents();
    return wc && !wc.isDestroyed() && wc === event.sender &&
      event.senderFrame === wc.mainFrame && wc.mainFrame.url === url;
  }
  function cancel() {
    if (active) active.abort();
    active = null;
  }
  ipc.on('journal:cancel', event => { if (trusted(event)) cancel(); });
  ipc.handle('journal:compile', async (event, job) => {
    if (!trusted(event) || active) throw Error('無法接受此編譯請求。');
    const ctrl = active = new AbortController();
    const pending = previous.then(async () => {
      ctrl.signal.throwIfAborted();
      return compile(directory, job, ctrl.signal);
    });
    previous = pending.catch(() => {});
    try {
      const result = await pending;
      if (active !== ctrl || !trusted(event)) throw Error('已取消編譯。');
      return result;
    } catch (e) {
      return { ok: false, pdf: null, exitCode: 1,
        log: ctrl.signal.aborted ? '已取消編譯。' : e.code ? '編譯資料錯誤：' + e.code : e.message };
    } finally {
      if (active === ctrl) active = null;
    }
  });
  return cancel;
}

module.exports = { compile, install };

// Only the packager runs this entry point. A constant smoke document primes
// the immutable format; never persist or share an author's compilation cache.
if (require.main === module && process.argv[2] === '--prepare-format') {
  const seed = String.raw`\documentclass[aps,reprint,prl]{revtex4-2}
\begin{document}
Sample
\end{document}
`;
  processFiles(path.resolve(process.argv[3]), new Map([['main.tex',seed]]),
    new AbortController().signal, true).catch(e => { console.error(e.message); process.exitCode = 1; });
}
