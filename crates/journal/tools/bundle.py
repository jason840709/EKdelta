"""Provision fixed local resources separately from the (never online) demo."""
from pathlib import Path
import argparse
import csv
import hashlib
import io
import shutil
import tarfile

ROOT = Path(__file__).resolve().parent
ENGINE = "a98aa59ad5c1df39a6c9e56cbfc5088f2b11d6c179c0130b97998e4bd46a46da"
WRAPPER = "b95afa1ec8015359b735765e8801508c3e965f540cef5ed097a8609e095b77dc"
INDEX = "502df548a60828ce3b74543be525357049540fe6c363a8bccd4297fd2422fe93"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def check(data, size, digest, name):
    if len(data) != int(size) or sha(data) != digest:
        raise ValueError(f"大小或 SHA-256 不符，拒絕使用：{name}")
    return data


def regular(path, size, digest):
    if path.is_symlink() or not path.is_file() or path.stat().st_size != int(size):
        raise ValueError(f"檔案缺失或型別／大小錯誤：{path.name}")
    return check(path.read_bytes(), size, digest, path.name)


def locked(name, digest):
    path = ROOT / name
    data = path.read_bytes()
    if sha(data) != digest:
        raise ValueError(f"清單已變更：{name}")
    return list(csv.DictReader(io.StringIO(data.decode()), delimiter="\t"))


def files():
    return locked("files.lock.tsv", INDEX)


def engine(path):
    if path is None:
        found = shutil.which("tectonic")
        if not found:
            raise ValueError("尚未提供相符的 Tectonic 0.17.0 靜態引擎，拒絕自動改用其他引擎")
        path = Path(found).resolve()
        # Recognize this exact preinstalled forwarder, but do not execute it.
        if path.stat().st_size == 154 and sha(path.read_bytes()) == WRAPPER:
            path = (path.parent / "../../native/tectonic/tectonic").resolve()
    return regular(path, 26401904, ENGINE)


def verify(root):
    tex = root / "tex"
    if tex.is_symlink() or not tex.is_dir():
        raise ValueError("離線套件目錄 tex 缺失或不是實體目錄")
    if not (tex / "revtex4-2.cls").is_file():
        raise ValueError("缺少 revtex4-2.cls，無法編譯國際論文。請修復隨附的 REVTeX 4.2 離線套件。")
    items = files()
    expected = {"SHA256SUM"} | {r["filename"] for r in items}
    if {p.name for p in tex.iterdir()} != expected:
        raise ValueError("離線套件檔案清單不符，請重新備妥")
    for r in items:
        regular(tex / r["filename"], r["bytes"], r["sha256"])
    regular(tex / "SHA256SUM", 64, sha(INDEX.encode()))
    engine(root / "tectonic")


def download(row):
    import urllib.request as http

    class Direct(http.HTTPRedirectHandler):
        def redirect_request(self, *args):
            raise ValueError("禁止自動轉址")

    with http.build_opener(Direct).open(row["url"], timeout=60) as r:
        if r.status != 200:
            raise ValueError(f"HTTP {r.status}")
        buf = r.read(int(row["bytes"]) + 1)
    return check(buf, row["bytes"], row["sha256"], row["archive"])


def collect(cache, fetch):
    data = {}
    for row in locked("sources.lock.tsv", "a2e15c14f4a0bb393acf638b68dbead7d03405ca89f6b38d569850df9ca603b2"):
        name = row["archive"]
        path = cache / name
        if fetch and not path.exists():
            print(f"取得 {name} {row['version']} {row['license']}", flush=True)
            buf = download(row)
            with path.open("xb") as f:
                f.write(buf)
        data[name] = regular(path, row["bytes"], row["sha256"])
    return data


def compose(packages):
    result = {}
    entries = files()
    for archive, buf in packages.items():
        targets = [r for r in entries if r["archive"] == archive]
        wanted = {p for r in targets for p in r["member"].split("+")}
        if archive == "tectonic.crate":
            wanted.add("tectonic-0.17.0/LICENSE")
        parts = {}
        with tarfile.open(fileobj=io.BytesIO(buf), mode="r|*") as tar:
            total = 0
            for m in tar:
                total += m.size
                if total > 100_000_000:
                    raise ValueError(f"解包超額：{archive}")
                if m.name not in wanted:
                    continue
                if not m.isfile() or m.name in parts or m.size > 3_000_000:
                    raise ValueError(f"套件成員不正確：{m.name}")
                parts[m.name] = tar.extractfile(m).read()
        if set(parts) != wanted:
            raise ValueError(f"套件缺件：{archive}")
        if archive == "tectonic.crate":
            result["LICENSE.tectonic"] = parts["tectonic-0.17.0/LICENSE"]
        for r in targets:
            result[r["filename"]] = b"\n".join(parts[p] for p in r["member"].split("+"))
    # Local mapping for the two MSBM10 variants of the reduced Planck constant.
    # Without this, the math looks right but copies out as a tilde.
    result["glyphlist.txt"] += (
        b"\n# EKdelta addition: AMSb Planck symbols; original Adobe table above unchanged.\n"
        b"planckover2pi;210F\nplanckover2pi1;210F\n")
    for r in entries:
        name = r["filename"]
        if name in ("ckx.map", "kanjix.map"):
            result[name] = b"% Latin-only fixture; no CJK font mapping.\n"
        check(result[name], r["bytes"], r["sha256"], name)
    return result


def main():
    p = argparse.ArgumentParser(description="僅給開發／封裝端；不執行下載來的腳本。")
    p.add_argument("cache", type=Path, help="原始壓縮檔目錄，不放稿件")
    p.add_argument("destination", type=Path, help="尚不存在的新目錄")
    p.add_argument("--engine", type=Path, help="同 SHA-256 的實體引擎；不指定則找已知入口")
    p.add_argument("--fetch", action="store_true", help="只從版本清單指定官方網址取得缺少的原件")
    a = p.parse_args()
    if a.destination.exists():
        raise ValueError("目的地已存在；請改用另一個目錄")
    a.cache.mkdir(mode=0o700, exist_ok=True)
    items = compose(collect(a.cache, a.fetch))
    native = engine(a.engine)
    dest = a.destination
    dest.mkdir(mode=0o700)
    (dest / "tectonic").write_bytes(native)
    (dest / "tectonic").chmod(0o500)
    (dest / "LICENSE.tectonic").write_bytes(items.pop("LICENSE.tectonic"))
    tex = dest / "tex"
    tex.mkdir()
    items["SHA256SUM"] = INDEX.encode()
    for name, value in items.items():
        (tex / name).write_bytes(value)
    verify(dest)
    print(f"Tectonic {len(native)} B；TeX 含字型 {sum(map(len,items.values()))} B（{len(items)} 檔）；已回讀核對")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, tarfile.TarError) as exc:
        raise SystemExit(str(exc))
