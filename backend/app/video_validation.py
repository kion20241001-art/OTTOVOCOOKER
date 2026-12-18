"""Decode and canonicalize short MP4s; never trust extension, MIME or client duration."""
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import threading
from fractions import Fraction
from pathlib import Path
from .errors import DomainError

MAX_VIDEO_BYTES=32*1024*1024
_decoders=threading.BoundedSemaphore(2)  # ponytail: two per process; size worker count with CPU capacity.
VIDEO_FLAGS=('-v','error','-nostdin','-threads','1','-filter_threads','1','-filter_complex_threads','1','-protocol_whitelist','file')

def tool(name,*args):
    result=subprocess.run([sys.executable,'-m','app.video_tool',name,*map(str,args)],
        cwd=Path(__file__).parents[1],env={'PATH':os.defpath,'PYTHONPATH':os.pathsep.join(sys.path)},
        stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=45,check=False)
    if result.returncode or len(result.stdout)>65536: raise ValueError('decoder rejected')
    return result.stdout

def probe(path):
    return json.loads(tool('ffprobe','-v','error','-protocol_whitelist','file','-f','mov',
        '-enable_drefs','0','-use_absolute_path','0','-show_entries',
        'format=duration:stream=codec_type,codec_name,width,height,avg_frame_rate,pix_fmt,sample_aspect_ratio:stream_disposition=attached_pic',
        '-of','json',path))

def check_report(report):
    streams=report.get('streams',[])
    videos=[s for s in streams if s.get('codec_type')=='video']
    audio=[s for s in streams if s.get('codec_type')=='audio']
    if len(videos)!=1 or len(audio)>1 or len(streams)!=len(videos)+len(audio): raise ValueError('streams')
    v=videos[0];w,h=v.get('width',0),v.get('height',0)
    duration=float(report['format']['duration']);fps=float(Fraction(v['avg_frame_rate']))
    if not 10<=duration<=15 or not 0<fps<=30: raise ValueError('duration or fps')
    if not 270<=w<=1080 or not 480<=h<=1920 or w%2 or h%2 or not .5<=w/h<=.65: raise ValueError('portrait dimensions')
    if v.get('sample_aspect_ratio','1:1') not in ('1:1','N/A'): raise ValueError('square pixels required')
    if v.get('codec_name')!='h264' or v.get('disposition',{}).get('attached_pic'): raise ValueError('codec')
    if audio and audio[0].get('codec_name')!='aac': raise ValueError('audio codec')
    return {'duration_seconds':duration,'width':w,'height':h,'fps':fps,'has_audio':bool(audio)}

def validate_video(data):
    if not data or len(data)>MAX_VIDEO_BYTES or data[4:8]!=b'ftyp': raise DomainError('VIDEO_REJECTED',422)
    if not _decoders.acquire(blocking=False): raise DomainError('RATE_LIMITED',429)
    try:
        with tempfile.TemporaryDirectory(prefix='ottovo-video-') as d:
            source,clean,poster=[Path(d)/n for n in ('source.mp4','clean.mp4','poster.jpg')]
            source.write_bytes(data);check_report(probe(source))
            tool('ffmpeg',*VIDEO_FLAGS,'-f','mov',
                '-enable_drefs','0','-use_absolute_path','0','-i',source,'-map','0:v:0','-map','0:a:0?',
                '-map_metadata','-1','-map_chapters','-1','-t','16','-vf','fps=30',
                '-c:v','libx264','-preset','veryfast','-crf','23','-pix_fmt','yuv420p','-threads','1',
                '-c:a','aac','-b:a','96k','-ac','2','-movflags','+faststart','-y',clean)
            report=check_report(probe(clean))
            tool('ffmpeg',*VIDEO_FLAGS,'-i',clean,
                '-frames:v','1','-vf','scale=540:-2','-threads','1','-y',poster)
            video=clean.read_bytes();cover=poster.read_bytes()
            if len(video)>MAX_VIDEO_BYTES or len(cover)>2*1024*1024: raise ValueError('output size')
            report.update(sha256=hashlib.sha256(video).hexdigest(),bytes=len(video))
            return report,video,cover
    except DomainError: raise
    except (OSError,ValueError,KeyError,TypeError,ZeroDivisionError,subprocess.SubprocessError):
        raise DomainError('VIDEO_REJECTED',422) from None
    finally: _decoders.release()
