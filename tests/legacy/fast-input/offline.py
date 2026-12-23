"""Deny non-local sockets for this test process and its descendants on Linux.

Only narrows permissions. This is not a filesystem sandbox or a replacement
for Chromium's sandbox. Never feed the tests untrusted HTML or documents.
"""
import ctypes as c
import errno
import os
import socket
import sys


class Comparison(c.Structure):
    _fields_ = [('arg', c.c_uint), ('op', c.c_int),
                ('a', c.c_uint64), ('b', c.c_uint64)]


def deny_network():
    # libseccomp's native ABI; SCMP_ACT_ALLOW, SCMP_ACT_ERRNO, SCMP_CMP_NE.
    allow, reject, not_equal = 0x7fff0000, 0x50000 | errno.EPERM, 1
    lib = c.CDLL('libseccomp.so.2')
    lib.seccomp_init.argtypes = [c.c_uint32]
    lib.seccomp_init.restype = c.c_void_p
    lib.seccomp_syscall_resolve_name.argtypes = [c.c_char_p]
    lib.seccomp_rule_add.argtypes = [c.c_void_p, c.c_uint32, c.c_int, c.c_uint]
    lib.seccomp_load.argtypes = [c.c_void_p]
    lib.seccomp_release.argtypes = [c.c_void_p]
    lib.seccomp_release.restype = None
    ctx = lib.seccomp_init(allow)
    if not ctx:
        raise SystemExit('seccomp_init failed')
    try:
        rule = Comparison(0, not_equal, socket.AF_UNIX, 0)
        for name in (b'socket', b'socketpair'):
            nr = lib.seccomp_syscall_resolve_name(name)
            if nr < 0 or lib.seccomp_rule_add(ctx, reject, nr, 1, rule):
                raise SystemExit('Cannot install offline socket rule')
        if lib.seccomp_load(ctx):
            raise SystemExit('Cannot activate offline socket filter')
    finally:
        lib.seccomp_release(ctx)
    for family in (socket.AF_INET, socket.AF_INET6):
        try:
            with socket.socket(family):
                raise SystemExit('Internet sockets still available')
        except PermissionError:
            pass


if __name__ == '__main__':
    if not sys.argv[1:]:
        raise SystemExit('Usage: python3 -I offline.py COMMAND [ARGS...]')
    deny_network()
    os.execvp(sys.argv[1], sys.argv[1:])
