"""Synthetic starter only. Build a fresh project, PDF and source ZIP, with no sockets."""
from pathlib import Path
import argparse
import ctypes as C
import os
import re
import struct
import subprocess
import sys
import time
import zipfile
from xml.sax.saxutils import escape

# Run with python3 -IB; import only reviewed adjacent helpers.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from bundle import sha, verify
from guard import offline

# Only reviewed outputs may enter this pilot; do not process arbitrary TeX or images.
ORIGINAL = {
    "manuscript.md": "d79c34cb12601ed87e3d4456e919bae3e4d4189ca76bf0594a7f08d4613886a5",
    "main.tex": "8dded627b6fbd1349a4caa14915e334f1a0e6e3953b06df53b6f963d7cfcc5e9",
}
ILLUSTRATED = {
    "manuscript.md": "7d9b2b50c9cf1ab72cb369fde550a1493f70a113091dc334bb0d8d24ceb38ec5",
    "main.tex": "253ef22749bf821b1e93e6bb0154fb6d6a60dcaddf5cbfe633c5de0aaf66e859",
    "figs/fig1.pdf": "b793d608e4cbbf80338364c0ff45bdbca495cc6b6b7493e8fc8cc4075c63d06f",
}


def snapshot(src, expected):
    content = {}
    if src.is_symlink() or (src / "figs").is_symlink():
        raise ValueError("來源不接受連結")
    for name, digest in expected.items():
        path = src / name
        if not path.is_file() or path.is_symlink() or path.stat().st_size > 100_000:
            raise ValueError(f"範本缺件或不正確：{name}")
        data = path.read_bytes()
        if sha(data) != digest:
            raise ValueError(f"範本已更動，停止以免混入舊版：{name}")
        content[name] = data
    return content


def monitor(tex):
    libc = C.CDLL(None)
    fd = libc.inotify_init1(os.O_NONBLOCK | os.O_CLOEXEC)
    if fd < 0 or libc.inotify_add_watch(fd, os.fsencode(tex), 0x20) < 0:
        raise ValueError("無法監看套件開檔")
    return fd


def opened(fd):
    names = set()
    while True:
        try:
            buf = os.read(fd, 1 << 20)
        except BlockingIOError:
            break
        while buf:
            i, flags, _, size = struct.unpack("iIII", buf[:16])
            if i < 0 or flags & 0x4000:
                raise ValueError("監看溢出")
            names.add(os.fsdecode(buf[16:16+size].split(b"\0")[0]))
            buf = buf[16+size:]
    os.close(fd)
    return sorted(names - {""})


def run():
    p = argparse.ArgumentParser(description="在 Linux 離線試排兩種經核對的範本之一")
    p.add_argument("bundle", type=Path, help="已驗的引擎與套件根目錄")
    p.add_argument("converter", type=Path, help="剛從本倉庫建出的 ekdelta-journal")
    p.add_argument("output", type=Path, help="新輸出目錄")
    p.add_argument("--cache", required=True, type=Path, help="新建的空快取位置")
    p.add_argument("--figure", action="store_true")
    a = p.parse_args()
    root = a.bundle.resolve()
    verify(root)
    out, cache = a.output.resolve(), a.cache.resolve()
    out.mkdir(mode=0o700)
    cache.mkdir(mode=0o700)
    (out / "empty").mkdir()
    (out / "fonts.conf").write_text(
        "<fontconfig><dir>" + escape(str(out / "empty")) + "</dir><cachedir>" +
        escape(str(cache)) + "</cachedir></fontconfig>", encoding="utf-8")
    env = dict(HOME=str(out), TMPDIR=str(out), PATH="", LC_ALL="C", TZ="UTC",
               XDG_CONFIG_HOME=str(out / "config"), XDG_CACHE_HOME=str(cache),
               FONTCONFIG_FILE=str(out / "fonts.conf"), SOURCE_DATE_EPOCH="1797465600")
    def call(cmd, cwd, stdout):
        subprocess.run(cmd, check=True, cwd=cwd, env=env, timeout=60,
                       stdin=subprocess.DEVNULL, stdout=stdout, stderr=subprocess.STDOUT)
    offline()
    project = out / "project"
    with (out / "converter.log").open("xb") as log:
        call([a.converter.resolve(), project] + (["--figure"] if a.figure else []), out, log)
    expected = ILLUSTRATED if a.figure else ORIGINAL
    source = snapshot(project, expected)
    work = out / "work"
    work.mkdir()
    for name, data in source.items():
        if name == "manuscript.md":
            continue
        (work / name).parent.mkdir(exist_ok=True)
        (work / name).write_bytes(data)
    fd = monitor(root / "tex")
    with (out / "engine.log").open("xb") as log:
        start = time.perf_counter()
        call([root / "tectonic", "-C", "--untrusted", "-b", root / "tex",
              "--keep-logs", "-p", "main.tex"], work, log)
        elapsed = time.perf_counter() - start
    used = opened(fd)
    (out / "opened.txt").write_text("\n".join(used) + "\n")
    if not {"revtex4-2.cls", "lmroman10-regular.otf", "cmmi10.pfb"} <= set(used):
        raise ValueError("缺少本地 REVTeX 或字型讀取證據")
    final_log = (work / "main.log").read_text(errors="replace")
    error = re.search(r"^!|Missing character:|Overfull|undefined|multiply defined|Error:", final_log, re.M)
    if error or "Document Class: revtex4-2 2022/06/05 4.2f" not in final_log:
        raise ValueError("最終排版檢查未通過，請看 work/main.log")
    if not (work / "main.blg").exists():
        raise ValueError("未找到應有的 BibTeX 紀錄")
    else:
        bib = (work / "main.blg").read_text(errors="replace")
        warnings = [s for s in bib.splitlines() if s.startswith("Warning--")]
        known = [f'Warning--I didn\'t find a database entry for "{key}"'
                 for key in ("sondhi1997", "sachdev2011", "datta1995", "bardeen1961")]
        known.append("Warning--jnrlst (dependency: not reversed) set 1")
        if "error message" in bib or sorted(warnings) != sorted(known):
            raise ValueError("BibTeX 訊息與預期不符，請看 work/main.blg")
        print("手寫書目：BibTeX 另查 Notes 資料庫有 5 個既知警告，詳見 work/main.blg。")
    pdf = (work / "main.pdf").read_bytes()
    if not pdf.startswith(b"%PDF-") or not pdf.rstrip().endswith(b"%%EOF"):
        raise ValueError("PDF 不完整")
    for name, data in source.items():
        if name != "manuscript.md" and (work / name).read_bytes() != data:
            raise ValueError(f"試編來源變更：{name}")
    with zipfile.ZipFile(out / "source.zip", "x") as z:
        for name, data in source.items():
            z.writestr(zipfile.ZipInfo(name), data, compress_type=zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(out / "source.zip") as z:
        if z.testzip() or z.namelist() != list(source) or any(z.read(k) != v for k, v in source.items()):
            raise ValueError("原稿包核對失敗")
    (out / "preview.pdf").write_bytes(pdf)
    print(f"冷編譯 {elapsed:.3f} s；本地套件讀取 {len(used)} 檔；PDF {len(pdf)} B，SHA-256 {sha(pdf)}")


if __name__ == "__main__":
    try:
        run()
    except (ValueError, OSError, subprocess.SubprocessError) as exc:
        raise SystemExit(str(exc))
