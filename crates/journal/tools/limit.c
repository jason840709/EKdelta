/* Linux x86_64 only. Static entrypoint *inside* bubblewrap's empty root.
 * The helper thread admits exactly one exec of the pinned engine. execve
 * consumes both the helper thread and the CLOEXEC listener. Subsequent execve
 * calls fail (no listener); execveat and process/thread creation are denied. */
#define _GNU_SOURCE
#include <stddef.h>
#include <errno.h>
#include <fcntl.h>
#include <linux/audit.h>
#include <linux/filter.h>
#include <linux/seccomp.h>
#include <sys/prctl.h>
#include <sys/resource.h>
#include <sys/statvfs.h>
#include <sys/socket.h>
#include <sys/syscall.h>
#include <stdio.h>
#include <stdlib.h>
#include <pthread.h>
#include <stdatomic.h>
#include <sys/ioctl.h>
#include <unistd.h>

static void refuse(void) {
    fputs("Journal sandbox setup failed.\n", stderr);
    _exit(125);
}

static void limit(int which, rlim_t n) {
    struct rlimit r = { n, n };
    if (setrlimit(which, &r) < 0) refuse();
}


#define FIELD(field) BPF_STMT(BPF_LD+BPF_W+BPF_ABS, offsetof(struct seccomp_data,field))
#define RET(value) BPF_STMT(BPF_RET+BPF_K,value)
#define OK(name) BPF_JUMP(BPF_JMP+BPF_JEQ+BPF_K,SYS_##name,0,1), RET(SECCOMP_RET_ALLOW)
#define DENY RET(SECCOMP_RET_ERRNO | EPERM)
static struct sock_filter filter[] = {
    FIELD(arch), BPF_JUMP(BPF_JMP+BPF_JEQ+BPF_K, AUDIT_ARCH_X86_64,1,0),
    RET(SECCOMP_RET_KILL_PROCESS),
    FIELD(nr),
    BPF_JUMP(BPF_JMP+BPF_JEQ+BPF_K,SYS_execve,0,1), RET(SECCOMP_RET_USER_NOTIF),
    OK(read), OK(write), OK(readv), OK(writev), OK(pread64), OK(pwrite64),
    OK(lseek), OK(close), OK(open), OK(openat), OK(stat), OK(fstat), OK(lstat),
    OK(newfstatat), OK(statx), OK(access), OK(faccessat), OK(faccessat2),
    OK(getdents64), OK(readlink), OK(readlinkat), OK(getcwd), OK(chdir),
    OK(mkdir), OK(mkdirat), OK(rmdir), OK(unlink), OK(unlinkat), OK(rename),
    OK(renameat), OK(renameat2), OK(ftruncate), OK(fsync), OK(fdatasync),
    OK(fchmod), OK(fcntl), OK(flock), OK(umask), OK(utimensat),
    OK(brk), OK(mmap), OK(mprotect), OK(madvise), OK(munmap), OK(mremap),
    OK(set_tid_address), OK(set_robust_list), OK(arch_prctl), OK(futex),
    OK(rt_sigaction), OK(rt_sigprocmask), OK(rt_sigreturn), OK(sigaltstack),
    OK(gettid), OK(getpid), OK(getppid), OK(getuid), OK(getgid), OK(geteuid),
    OK(getegid), OK(getrandom), OK(gettimeofday), OK(clock_gettime),
    OK(sched_getaffinity), OK(time), OK(uname), OK(getrlimit), OK(getrusage),
    OK(poll), OK(ppoll), OK(nanosleep), OK(clock_nanosleep),
    OK(exit), OK(exit_group), DENY
};

static _Atomic int listener = -1;
static void *accept_once(void *unused) {
    int fd;
    while ((fd = atomic_load(&listener)) < 0) usleep(1000);
    struct seccomp_notif n = {0};
    if (ioctl(fd, SECCOMP_IOCTL_NOTIF_RECV, &n) ||
        n.data.nr != SYS_execve || n.pid != (unsigned)getpid()) refuse();
    // The main thread is still trusted and single-purpose at this point:
    // its very first exec uses constant arguments, before loading any input.
    struct seccomp_notif_resp resp = { .id = n.id, .flags = SECCOMP_USER_NOTIF_FLAG_CONTINUE };
    if (ioctl(fd, SECCOMP_IOCTL_NOTIF_SEND, &resp)) refuse();
    return NULL;
}

int main(void) {
    if (close_range(3, ~0U, 0)) refuse();
    limit(RLIMIT_AS, 768UL<<20);
    limit(RLIMIT_CPU, 30);
    limit(RLIMIT_FSIZE, 32UL<<20);
    limit(RLIMIT_NOFILE, 64);
    limit(RLIMIT_CORE, 0);
    struct sock_fprog prog = { sizeof(filter) / sizeof(*filter), filter };
    struct statvfs flags;
    if (statvfs("/in", &flags) || !(flags.f_flag & ST_RDONLY) ||
        statvfs("/tex", &flags) || !(flags.f_flag & ST_RDONLY) ||
        statvfs("/", &flags) || !(flags.f_flag & ST_RDONLY)) refuse();
    pthread_t guard;
    if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) ||
        pthread_create(&guard, NULL, accept_once, NULL)) refuse();
    int fd = syscall(SYS_seccomp, SECCOMP_SET_MODE_FILTER, SECCOMP_FILTER_FLAG_NEW_LISTENER, &prog);
    if (fd < 0 || fcntl(fd, F_GETFD) != FD_CLOEXEC) refuse();
    atomic_store(&listener, fd);
    if (socket(AF_INET, SOCK_STREAM, 0) != -1 || errno != EPERM ||
        socket(AF_UNIX, SOCK_STREAM, 0) != -1 || errno != EPERM ||
        syscall(SYS_execveat, 3, "", NULL, NULL, AT_EMPTY_PATH) != -1 || errno != EPERM ||
        open("/tex/revtex4-2.cls", O_WRONLY) != -1 ||
        open("/in/main.tex", O_WRONLY) != -1) refuse();
    char *cmd[] = { "tectonic", "-C", "--untrusted", "-b", "/tex", "--keep-logs",
                    "-o", "/out", "/in/main.tex", NULL };
    char *env[] = { "PATH=", "HOME=/work", "TMPDIR=/work", "TZ=UTC", "LC_ALL=C",
                    "XDG_CONFIG_HOME=/work/config", "XDG_CACHE_HOME=/work/cache",
                    "FONTCONFIG_FILE=/fonts.conf", "SOURCE_DATE_EPOCH=1797465600", NULL };
    execve("/tectonic", cmd, env);
    refuse();
}
