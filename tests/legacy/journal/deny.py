"""Linux: disable namespace creation in this process only, require refusal."""
from pathlib import Path
import ctypes as c
import errno
import subprocess

sc = c.CDLL("libseccomp.so.2")
sc.seccomp_init.argtypes = [c.c_uint32]
sc.seccomp_init.restype = c.c_void_p
sc.seccomp_syscall_resolve_name.argtypes = [c.c_char_p]
sc.seccomp_rule_add.argtypes = [c.c_void_p, c.c_uint32, c.c_int, c.c_uint]
sc.seccomp_load.argtypes = [c.c_void_p]
ctx = sc.seccomp_init(0x7fff0000)
nr = sc.seccomp_syscall_resolve_name(b"unshare")
if not ctx or nr < 0 or sc.seccomp_rule_add(ctx, 0x50000 | errno.EPERM, nr, 0) or sc.seccomp_load(ctx):
    raise RuntimeError("Cannot set negative-control filter")
subprocess.run(["node", "-e", r"""
const {compile} = require('./desktop/src/journal');
const root = require('node:path').resolve('desktop/resources/journal/linux-x64');
const job = {mainTex:String.raw`\documentclass[aps,prl]{revtex4-2}
\begin{document}Unexpected output\end{document}`, files:[]};
require('node:assert/strict').rejects(compile(root,job,new AbortController().signal),/隔離環境啟動失敗/)
  .then(() => console.log("PASS: namespace failure refused"),e=>{ console.error(e);process.exitCode=1; });
"""],cwd=Path(__file__).resolve().parents[2],check=True)
