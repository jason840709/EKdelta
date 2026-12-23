/* EKdelta 建置：一次產出兩種成品。
     dist/EKdelta.html      單一 HTML，可直接用瀏覽器開，也可嵌進其他網頁
     dist/desktop/          桌面版畫面：index.html 加上獨立的程式檔
   用法：npm run build            建置
         npm run build -- --check  只檢查現有成品與原始碼一致
   只用 package-lock.json 鎖定的工具，不連網。 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import * as esbuild from 'esbuild';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (name) => readFileSync(join(ROOT, name), 'utf8');
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const { version } = JSON.parse(read('package.json'));

/** 說明文件與模板以文字匯入；去掉檔尾換行，和 1.3.2 內建文件的內容一致。 */
const documents = {
  name: 'documents',
  setup(build) {
    build.onLoad({ filter: /\.(md|markdown)$/ }, (args) => ({
      contents: readFileSync(args.path, 'utf8').replace(/\n+$/, ''),
      loader: 'text',
    }));
  },
};

/** 1.3.2 的全域名稱。嵌入 EKdelta 的網頁、桌面外殼與測試仍以這些名稱呼叫；
    程式內部一律用 import，不經過這一層。名單在 src/compat/legacy-globals.json。 */
const legacyGlobals = {
  name: 'legacy-globals',
  setup(build) {
    build.onResolve({ filter: /^virtual:legacy-globals$/ }, () => ({ path: 'legacy-globals', namespace: 'legacy' }));
    build.onLoad({ filter: /.*/, namespace: 'legacy' }, () => {
      const names = JSON.parse(read('src/compat/legacy-globals.json'));
      const modules = [...new Set(Object.values(names).map((entry) => entry.module))];
      const imports = modules.map((path, i) => `import * as m${i} from './${path}';`);
      const entries = Object.entries(names).map(([name, { module, setter }]) => {
        const m = `m${modules.indexOf(module)}`;
        return `  ${name}: { configurable: true, get: () => ${m}.${name}, set: ${setter ? `(value) => { ${m}.${setter}(value); }` : 'readOnly'} },`;
      });
      return {
        contents: `${imports.join('\n')}\nconst readOnly = () => {};\nObject.defineProperties(globalThis, {\n${entries.join('\n')}\n});\n`,
        resolveDir: join(ROOT, 'src'),
      };
    });
  },
};

export async function bundle() {
  const result = await esbuild.build({
    absWorkingDir: ROOT,
    entryPoints: ['src/main.ts'],
    bundle: true,
    write: false,
    format: 'iife',
    target: 'es2022',
    charset: 'utf8',
    legalComments: 'none',
    logLevel: 'warning',
    plugins: [documents, legacyGlobals],
  });
  await esbuild.stop();
  return result.outputFiles[0].text;
}

function style(name) {
  return read(`src/styles/${name}.css`).replace(
    /url\((["']?)asset:([^|)]+)\|([^"')]+)\1\)/g,
    (_, quote, file, mime) => `url(${quote}data:${mime};base64,${readFileSync(join(ROOT, 'src/assets', file)).toString('base64')}${quote})`,
  );
}

function verifyVendor() {
  for (const [name, expected] of Object.entries(JSON.parse(read('src/vendor-hashes.json')))) {
    if (sha256(readFileSync(join(ROOT, name))) !== expected) throw new Error(`第三方檔案被改動：${name}`);
  }
}

function checkSyntax(html) {
  let count = 0;
  for (const [, open, body] of html.matchAll(/(<script\b[^>]*>)([\s\S]*?)<\/script\s*>/gi)) {
    if (/application\/json|text\/plain|\bsrc=/.test(open)) continue;
    new vm.Script(body, { filename: `inline-${count++}.js` });
  }
  return count;
}

export async function build() {
  verifyVendor();
  const main = await bundle();
  const manifest = JSON.stringify({ name: 'EKdelta', app_version: version, main_sha256: sha256(main) });
  const files = {};
  const page = (external) => {
    const script = (name, code, tag) => {
      if (!external) {
        if (/<\/script/i.test(code)) throw new Error(`${name} 含有 </script>，不能內嵌`);
        return tag + code + '</script>';
      }
      files[`desktop/${name}`] = code;
      return tag.replace('>', ` src="./${name}">`) + '</script>';
    };
    const html = read('src/template.html')
      .replace(/\/\*@style:([^@]+)@\*\//g, (_, name) => style(name))
      .replace(/(<script\b[^>]*>)\/\*@file:([^@]+)@\*\/<\/script>/g, (_, tag, name) =>
        tag.includes('text/plain') ? tag + read(name) + '</script>' : script(name.replace(/^.*\//, ''), read(name), tag))
      .replace(/(<script\b[^>]*>)\/\*@bundle:main@\*\/<\/script>/, (_, tag) => script('main.js', main, tag))
      .replace('/*@manifest@*/', () => manifest)
      .replaceAll('/*@version@*/', version);
    if (/\/\*@(?:style|file|bundle|manifest)/.test(html)) throw new Error('範本裡還有沒處理的標記');
    checkSyntax(html);
    return html;
  };
  files['EKdelta.html'] = page(false);
  files['desktop/index.html'] = page(true);
  return files;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  // 先拿掉舊成品：建置失敗時測試就跑不起來，不會誤測上一次的結果
  if (!check) for (const old of ['EKdelta.html', 'desktop']) rmSync(join(ROOT, 'dist', old), { recursive: true, force: true });
  for (const [name, content] of Object.entries(await build())) {
    const path = join(ROOT, 'dist', name);
    if (check) {
      if (!existsSync(path) || readFileSync(path, 'utf8') !== content) {
        console.error(`dist/${name} 和原始碼不一致，請執行 npm run build`);
        process.exitCode = 1;
      }
      continue;
    }
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    console.log(`dist/${name}  ${(Buffer.byteLength(content) / 1e6).toFixed(2)} MB  ${sha256(content).slice(0, 16)}`);
  }
}
