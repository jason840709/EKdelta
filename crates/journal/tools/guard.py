"""Linux network prohibition for the offline fixture. Not a TeX sandbox."""
import ctypes as C
import errno
import socket
import resource


def offline():
    lib = C.CDLL("libseccomp.so.2")
    lib.seccomp_init.restype = C.c_void_p
    lib.seccomp_syscall_resolve_name.argtypes = [C.c_char_p]
    lib.seccomp_rule_add.argtypes = [C.c_void_p, C.c_uint32, C.c_int, C.c_uint]
    lib.seccomp_load.argtypes = [C.c_void_p]
    lib.seccomp_release.argtypes = [C.c_void_p]
    allow = 0x7fff0000
    deny = 0x50000 | errno.EPERM
    ctx = lib.seccomp_init(allow)
    if not ctx:
        raise RuntimeError("seccomp_init")
    try:
        for name in (b"socket", b"socketpair", b"connect", b"sendto", b"sendmsg",
                     b"sendmmsg", b"listen", b"accept", b"accept4", b"io_uring_setup"):
            n = lib.seccomp_syscall_resolve_name(name)
            if n < 0 or lib.seccomp_rule_add(ctx, deny, n, 0):
                raise RuntimeError(f"seccomp_rule_add: {name!r}")
        if lib.seccomp_load(ctx):
            raise RuntimeError("seccomp_load")
    finally:
        lib.seccomp_release(ctx)
    # Probe only socket creation, never connect to any destination.
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM):
            raise RuntimeError("網路隔離未生效")
    except PermissionError as e:
        if e.errno != errno.EPERM:
            raise
    for kind, cap in [(resource.RLIMIT_AS, 1024**3), (resource.RLIMIT_CPU, 45),
                      (resource.RLIMIT_FSIZE, 64 * 1024**2)]:
        resource.setrlimit(kind, (cap, cap))
    print("socket(AF_INET) = EPERM；離線限制已生效", flush=True)
