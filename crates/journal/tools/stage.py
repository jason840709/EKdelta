"""Build the Linux desktop's pinned, standalone journal resource tree."""
import argparse
from pathlib import Path
import shutil
import subprocess
import sys

tools = Path(__file__).resolve().parent

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("cache", type=Path)
    ap.add_argument("destination", type=Path)
    ap.add_argument("--fetch", action="store_true")
    ap.add_argument("--engine", type=Path)
    args = ap.parse_args()
    dest = args.destination.resolve()
    cmd = [sys.executable, "-IB", tools / "bundle.py", args.cache, dest]
    if args.fetch:
        cmd.append("--fetch")
    if args.engine:
        cmd.extend(("--engine", args.engine))
    dest.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(cmd, check=True)
    subprocess.run(["/usr/bin/gcc", "-static", "-Wall", "-Werror", "-Os", "-s",
                    "-fstack-protector-strong", "-o", dest / "limit", tools / "limit.c"], check=True)
    shutil.copyfile(tools / "files.lock.tsv", dest / "files.lock.tsv")
    shutil.copyfile(tools / "fonts.conf", dest / "fonts.conf")
    host = tools.parents[2] / "desktop/src/journal.js"
    subprocess.run(["node", host, "--prepare-format", dest], check=True)
    for f in dest.iterdir():
        if f.is_file():
            f.chmod(0o500 if f.name in ("limit", "tectonic") else 0o400)
    for f in (dest / "tex").iterdir():
        f.chmod(0o400)

if __name__ == "__main__":
    main()
