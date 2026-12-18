"""Trusted launcher: native video tools inherit limits, no credentials, and no network."""
import os
import sys
from .validator_entry import restrict

if __name__ == '__main__':
    tool=sys.argv[1]
    if tool not in ('ffmpeg','ffprobe'): raise SystemExit(2)
    restrict(video=True)
    os.execve('/usr/bin/'+tool,[tool,*sys.argv[2:]],{'PATH':'/usr/bin:/bin','LANG':'C'})
