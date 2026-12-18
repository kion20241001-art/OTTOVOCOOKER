"""Subprocess entry. This process gets no API, database, SMS or S3 credentials."""
import ctypes
import errno
import json
import resource
import sys
from pathlib import Path
from .media_validation import validate, sanitize_image,Rejected

def restrict(video=False):
    resource.setrlimit(resource.RLIMIT_CPU,(40,40) if video else (5,5))
    memory=(768 if video else 512)*1024*1024
    resource.setrlimit(resource.RLIMIT_AS,(memory,memory))
    resource.setrlimit(resource.RLIMIT_FSIZE,(50*1024*1024,50*1024*1024))
    resource.setrlimit(resource.RLIMIT_NOFILE,(32,32))
    resource.setrlimit(resource.RLIMIT_CORE,(0,0))
    lib=ctypes.CDLL('libseccomp.so.2',use_errno=True)
    lib.seccomp_init.argtypes=[ctypes.c_uint32];lib.seccomp_init.restype=ctypes.c_void_p
    lib.seccomp_syscall_resolve_name.argtypes=[ctypes.c_char_p];lib.seccomp_syscall_resolve_name.restype=ctypes.c_int
    lib.seccomp_rule_add.argtypes=[ctypes.c_void_p,ctypes.c_uint32,ctypes.c_int,ctypes.c_uint]
    lib.seccomp_load.argtypes=[ctypes.c_void_p];lib.seccomp_release.argtypes=[ctypes.c_void_p]
    ctx=lib.seccomp_init(0x7fff0000)
    if not ctx: raise RuntimeError('seccomp unavailable')
    try:
        denied=['socket','socketpair','connect','bind','listen','accept','accept4','sendto','sendmsg','recvmsg','ptrace']
        if not video: denied+=['execve','execveat','fork','vfork','clone','clone3']
        for name in denied:
            num=lib.seccomp_syscall_resolve_name(name.encode())
            if num>=0 and lib.seccomp_rule_add(ctx,0x00050000|errno.EPERM,num,0)!=0: raise RuntimeError('seccomp rule failed')
        if lib.seccomp_load(ctx)!=0: raise RuntimeError('seccomp load failed')
    finally: lib.seccomp_release(ctx)

def main():
    kind,path,out=sys.argv[1:4]
    restrict()  # Fail closed on a platform without network isolation.
    data=Path(path).read_bytes()
    report=validate(data,kind)
    if out!='-': Path(out).write_bytes(sanitize_image(data))
    print(json.dumps(report,separators=(',',':')))

if __name__=='__main__':
    try: main()
    except Exception as exc:
        # All Rejected strings are source-code constants; never serialize decoder/input text.
        reason=str(exc) if isinstance(exc,Rejected) else type(exc).__name__
        print(json.dumps({'rejected':True,'reason_code':reason}))
        sys.exit(2)
