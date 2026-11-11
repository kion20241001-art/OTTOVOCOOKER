"""Local review only: ephemeral PostgreSQL + API + existing Vite app. Never uses a production DB."""
import argparse
import base64
import os
import secrets
import signal
import socket
import subprocess
import sys
import tempfile
import time
from contextlib import contextmanager
from pathlib import Path
from uuid import UUID
from urllib.request import urlopen
import pgserver

ROOT=Path(__file__).resolve().parents[1]

def ready(url,process):
    for _ in range(200):
        if process.poll() is not None:raise RuntimeError('Review process exited; inspect its local log.')
        try:
            with urlopen(url,timeout=.3) as response:
                if response.status==200:return
        except OSError:time.sleep(.1)
    raise RuntimeError('Review server did not become ready.')

@contextmanager
def review_stack(host='127.0.0.1',port=4173):
    if not (ROOT/'admin/node_modules/.bin/vite').exists():raise RuntimeError('Run npm ci in admin first.')
    if not (ROOT/'admin/public/app/index.html').exists():raise RuntimeError('Build the Flutter web review and copy client/build/web to admin/public/app first.')
    processes=[]
    with tempfile.TemporaryDirectory(prefix='ottovo-review-') as directory:
        temp=Path(directory);binary=Path(os.getenv('PG_BIN',Path(pgserver.__file__).parent/'pginstall/bin'))
        subprocess.run([str(binary/'initdb'),'-D',str(temp/'db'),'--auth=trust','--no-locale','--username=ottovo_review','-E','UTF8'],check=True,stdout=subprocess.DEVNULL)
        with socket.socket() as probe:probe.bind(('127.0.0.1',0));pgport=probe.getsockname()[1]
        log=(temp/'review.log').open('w')
        db=subprocess.Popen([str(binary/'postgres'),'-D',str(temp/'db'),'-k','','-h','127.0.0.1','-p',str(pgport)],stdout=log,stderr=log)
        processes.append(db)
        environment={**os.environ,'DATABASE_URL':f'postgresql://ottovo_review@127.0.0.1:{pgport}/postgres',
            'TOKEN_PEPPER':secrets.token_hex(32),'PHONE_ENCRYPTION_KEY':base64.urlsafe_b64encode(os.urandom(32)).decode(),
            'APP_ENV':'development','MEDIA_DRIVER':'local','MEDIA_ROOT':str(temp/'media'),'DEV_AUTH_ENABLED':'false',
            'PYTHONPATH':str(ROOT/'backend')+os.pathsep+os.environ.get('PYTHONPATH','')}
        try:
            from psycopg import connect
            for _ in range(100):
                try:
                    with connect(environment['DATABASE_URL'],connect_timeout=1):break
                except Exception:time.sleep(.1)
            else:raise RuntimeError('Review PostgreSQL unavailable.')
            sys.path.insert(0,str(ROOT/'backend'))
            from app.migrate import migrate
            from app.config import Settings
            from app.services import Service
            migrate(environment['DATABASE_URL'])
            settings=Settings(environment['DATABASE_URL'],environment['TOKEN_PEPPER'],environment['PHONE_ENCRYPTION_KEY'],media_root=temp/'media')
            service=Service(settings);tokens=[]
            with service.repo.connect() as connection:
                for index,roles in [(5,['content_ops']),(3,['asset_reviewer'])]:
                    uid=UUID(f'00000000-0000-4000-8000-{index:012}')
                    connection.execute('INSERT INTO users(id,phone_digest,phone_encrypted,roles) VALUES(%s,%s,%s,%s)',
                        (uid,str(uid),service.secrets.encrypt('phone','review-only'),roles))
                    tokens.append(service.new_session(connection,uid)['access_token'])
            api=subprocess.Popen([sys.executable,'-m','uvicorn','app.main:app','--host','127.0.0.1','--port','8000','--no-access-log','--log-level','warning'],
                cwd=ROOT/'backend',env=environment,stdout=log,stderr=log)
            processes.append(api);ready('http://127.0.0.1:8000/health',api)
            vite=subprocess.Popen([str(ROOT/'admin/node_modules/.bin/vite'),'--host',host,'--port',str(port),'--strictPort'],cwd=ROOT/'admin',stdout=log,stderr=log)
            processes.append(vite);ready(f'http://127.0.0.1:{port}/content',vite)
            yield {'maker':tokens[0],'reviewer':tokens[1],'url':f'http://127.0.0.1:{port}','database_url':environment['DATABASE_URL']}
        finally:
            for process in reversed(processes):
                if process.poll() is None:
                    process.terminate()
                    try:process.wait(timeout=10)
                    except subprocess.TimeoutExpired:process.kill();process.wait()
            log.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--host',default='127.0.0.1');parser.add_argument('--port',type=int,default=4173)
    parser.add_argument('--strictPort',action='store_true');args=parser.parse_args()
    def stop(signum,frame):raise KeyboardInterrupt
    signal.signal(signal.SIGTERM,stop)
    try:
        with review_stack(args.host,args.port):
            print('Local review ready. The database is temporary and administrator tokens are not exposed.',flush=True)
            signal.pause()
    except KeyboardInterrupt:pass

