"""Run the desktop test from a disposable checkout. Never load real profiles."""
import argparse
import ctypes as c
import errno
import os
from pathlib import Path
import socket
import subprocess
import tempfile


def no_internet():
    lib = c.CDLL("libseccomp.so.2")
    lib.seccomp_init.argtypes = [c.c_uint32]
    lib.seccomp_init.restype = c.c_void_p
    lib.seccomp_syscall_resolve_name.argtypes = [c.c_char_p]
    lib.seccomp_load.argtypes = [c.c_void_p]

    class Compare(c.Structure):
        _fields_ = [("arg", c.c_uint), ("op", c.c_int), ("a", c.c_uint64), ("b", c.c_uint64)]

    lib.seccomp_rule_add.argtypes = [c.c_void_p, c.c_uint32, c.c_int, c.c_uint]
    ctx = lib.seccomp_init(0x7fff0000)
    for name in (b"socket", b"socketpair"):
        nr = lib.seccomp_syscall_resolve_name(name)
        if not ctx or nr < 0 or lib.seccomp_rule_add(ctx, 0x50000 | errno.EPERM, nr, 1,
                                                   Compare(0, 1, socket.AF_UNIX, 0)):
            raise RuntimeError("Cannot set network restriction")
    if lib.seccomp_load(ctx):
        raise RuntimeError("Cannot apply network restriction")
    for family in (socket.AF_INET, socket.AF_INET6):
        try:
            socket.socket(family).close()
        except PermissionError:
            continue
        raise RuntimeError("Network restriction failed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offscreen", action="store_true", help="Replace single-instance lock and show offscreen")
    args = parser.parse_args()
    app = Path(__file__).resolve().parents[2] / "desktop"
    cmd = ["npm", "start", "--", "--lang=zh-TW", "--force-device-scale-factor=1",
           "--disable-gpu", "--disable-background-networking", "--disable-component-update",
           "--disable-sync", "--disable-extensions", "--enable-logging=stderr"]
    if args.offscreen:
        cmd.extend(["--ozone-platform=headless", "--headless", "--ozone-override-screen-size=1680,1024",
                    "--disable-gtk-ime", "--disable-features=UseGtkSystemTheme"])
    no_internet()
    with tempfile.TemporaryDirectory(prefix="journal-test-") as temp:
        env = {k:os.environ[k] for k in ("PATH", "LD_LIBRARY_PATH", "ELECTRON_OVERRIDE_DIST_PATH",
                                        "DISPLAY", "XAUTHORITY") if k in os.environ}
        env.update(HOME=temp, TMPDIR=temp, XDG_RUNTIME_DIR=temp, XDG_CACHE_HOME=temp+"/cache",
                   XDG_CONFIG_HOME=temp+"/config", EKDELTA_USER_DATA=temp+"/profile",
                   NO_AT_BRIDGE="1", LANG="C.UTF-8", LANGUAGE="zh_TW",
                   JOURNAL_TEST_DIR=str(app), JOURNAL_TEST_OFFSCREEN=str(int(args.offscreen)),
                   NODE_OPTIONS='--require="' + str(Path(__file__).resolve().with_suffix(".cjs")) + '"',
                   npm_config_offline="true", npm_config_audit="false", npm_config_update_notifier="false")
        subprocess.run(["timeout","-k","5","150",*cmd], cwd=app, env=env, check=True)


if __name__ == "__main__":
    main()
