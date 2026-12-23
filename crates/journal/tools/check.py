"""Regression gates for the two reviewed outputs. Use a trusted Poppler directory."""
from pathlib import Path
import argparse
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from offline import ILLUSTRATED, ORIGINAL, snapshot
from bundle import verify


def require(ok, problem):
    if not ok:
        raise ValueError(problem)


def check_pdf(out, poppler, figure):
    pdf = out / "preview.pdf"
    def read(app, *args):
        cmd = [poppler / app, *args]
        return subprocess.check_output(cmd, timeout=15, env={**os.environ, "LC_ALL": "C"}).decode()
    text = read("pdftotext", "-layout", pdf, "-")
    pages = text.rstrip().split("\f")
    require(len(pages) == 2 and "612 x 792 pts (letter)" in read("pdfinfo", pdf), "頁數或紙張")
    for token in ("Paper Title: A Concise Statement", "First Author", "Second Author",
                  "ℏω", "[1] or grouped citations [2, 3]", "(1)", "(2)", "TABLE I.", "Eq. (1)."):
        require(token in pages[0], token)
    for token in ("TABLE II.", "Sample derivation", "(3)", "prior work [4]", "[1] S. L. Sondhi",
                  "[2] S. Sachdev", "[3] S. Datta", "[4] J. Bardeen"):
        require(token in pages[1], token)
    require("??" not in text and "[?]" not in text, "未解決的引用")
    fonts = read("pdffonts", pdf).splitlines()[2:]
    require(len(fonts) == 23 and all(s.split()[-5:-2] == ["yes"] * 3 for s in fonts), "嵌入字型或 Unicode 對照")
    images = read("pdfimages", "-list", pdf).splitlines()[2:]
    if figure:
        require("FIG. 1. Synthetic" in pages[1] and "placeholder" not in text, "圖說")
        require(len(images) == 1 and images[0].split()[:5] == ["2", "0", "image", "192", "64"], "圖檔")
    else:
        require(not images and "Figure 1 placeholder" in pages[1], "原樣範本佔位說明")
    src = snapshot(out / "project", ILLUSTRATED if figure else ORIGINAL)
    with zipfile.ZipFile(out / "source.zip") as z:
        require(z.testzip() is None and z.namelist() == list(src), "原稿包檔案清單")
        require(all(z.read(k) == v for k, v in src.items()), "原稿包內容")
    print(f"通過：{out.name}，2 頁，23 款字型皆有嵌入與 Unicode 對照，原稿包 {len(src)} 檔")
    return src


def check_rejections(root, src, temp):
    bad = temp / "bad"
    shutil.copytree(root, bad, ignore=shutil.ignore_patterns("revtex4-2.cls"))
    result = subprocess.run([sys.executable, "-IB", HERE / "offline.py", bad, "unused",
                             temp / "denied", "--cache", temp / "cache"],
                            capture_output=True, timeout=10, text=True)
    require(result.returncode == 1 and "缺少 revtex4-2.cls" in result.stderr, "未提示缺少 class")
    require(not (temp / "denied").exists() and not (temp / "cache").exists(), "缺件仍編譯")
    print("通過：", result.stderr.strip(), "無輸出")
    for name, content in src.items():
        if name != "figs/fig1.pdf":
            (temp / name).write_bytes(content)
    for missing in (True, False):
        if not missing:
            (temp / "figs").mkdir()
            (temp / "figs/fig1.pdf").write_bytes(src["figs/fig1.pdf"][:-1] + b"!")
        try:
            snapshot(temp, ILLUSTRATED)
        except ValueError as exc:
            require("figs/fig1.pdf" in str(exc), "非預期失敗")
            print("通過：", exc)
        else:
            raise ValueError("未攔截缺圖或等長替圖")


def main():
    p = argparse.ArgumentParser()
    for arg in ("bundle", "original", "illustrated", "poppler", "scratch"):
        p.add_argument(arg, type=Path)
    a = p.parse_args()
    verify(a.bundle)
    check_pdf(a.original, a.poppler, False)
    src = check_pdf(a.illustrated, a.poppler, True)
    with tempfile.TemporaryDirectory(dir=a.scratch) as td:
        check_rejections(a.bundle, src, Path(td))


if __name__ == "__main__":
    main()
