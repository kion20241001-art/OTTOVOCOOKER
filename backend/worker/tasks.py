import hashlib
import os
import secrets
from datetime import timedelta
from uuid import uuid4
from celery import Celery
from psycopg.types.json import Jsonb
from app.config import Settings, MAX_TASK_ATTEMPTS, TASK_LEASE_SECONDS
from app.services import Service, now_utc, next_reply_slot
from app.storage import make_storage
from app.sandbox import inspect_bytes

celery=Celery('ottovo',broker=os.getenv('CELERY_BROKER_URL','redis://localhost:6379/0'))
celery.conf.update(task_acks_late=True,task_reject_on_worker_lost=True,worker_prefetch_multiplier=1,
                   task_soft_time_limit=50,task_time_limit=60,broker_transport_options={'visibility_timeout':120},
                   beat_schedule={'outbox':{'task':'ottovo.dispatch','schedule':5.0},'recovery':{'task':'ottovo.recover','schedule':30.0},'notes':{'task':'ottovo.reply','schedule':30.0}})

def default_service():
    settings=Settings.from_env();return Service(settings,make_storage(settings))

def run_task(task_id,s):
    repo=s.repo;lease=uuid4()
    with repo.connect() as c:
        task=repo.one(c,'tasks__run_task__1',(task_id,))
        if not task or task['status']!='queued' or task['available_at']>now_utc(): return 'ignored'
        if task['attempts']>=MAX_TASK_ATTEMPTS:
            s.repo.execute(c,'tasks__run_task__3',(task_id,))
            s.repo.execute(c,'tasks__run_task__4',(task_id,))
            return 'failed'
        media=repo.owned(c,'media',task['media_id'],task['owner_user_id'])
        if media['status']!='accepted' or not task['target_memory_id']: return 'ignored'
        s.repo.execute(c,'tasks__run_task__2',(lease,now_utc()+timedelta(seconds=TASK_LEASE_SECONDS),task_id))
    key=f"derived/{task['owner_user_id']}/{task_id}/photo-v1.jpg"
    try:
        data=s.storage.read(media['accepted_key'])
        if hashlib.sha256(data).hexdigest()!=media['expected_sha256']: raise ValueError('INPUT_CHANGED')
        _,clean=inspect_bytes(data,'image',sanitize=True)
        s.storage.write(key,clean)
        digest=hashlib.sha256(clean).hexdigest()
        with repo.connect() as c:
            current=repo.one(c,'tasks__run_task__5',(task_id,))
            if current['status']!='running' or current['lease_token']!=lease: return 'fenced'
            s.repo.execute(c,'tasks__run_task__6',(task_id,key,digest))
            s.repo.execute(c,'tasks__run_task__7',(key,task['target_memory_id'],task['owner_user_id'],task_id))
            s.repo.execute(c,'tasks__run_task__8',(key,task_id))
        return 'succeeded'
    except Exception:
        with repo.connect() as c:
            current=repo.one(c,'tasks__run_task__9',(task_id,))
            if current['status']!='running' or current['lease_token']!=lease: return 'fenced'
            exhausted=current['attempts']>=MAX_TASK_ATTEMPTS
            due=now_utc()+timedelta(seconds=2**current['attempts'])
            s.repo.execute(c,'tasks__run_task__10',('failed' if exhausted else 'queued',due,task_id))
            if exhausted:
                s.repo.execute(c,'tasks__run_task__11',(task_id,))
            else:
                s.repo.execute(c,'tasks__run_task__12',(uuid4(),task_id,Jsonb({'task_id':str(task_id)}),due))
        return 'failed' if exhausted else 'queued'

@celery.task(name='ottovo.generate')
def generate(task_id): return run_task(task_id,default_service())

@celery.task(name='ottovo.dispatch')
def dispatch():
    s=default_service()
    with s.repo.connect() as c:
        jobs=s.repo.all(c,'tasks__dispatch__1')
        for job in jobs:
            # Publish at least once. Commit failure may duplicate delivery; DB lease fences it.
            celery.send_task('ottovo.generate',args=[str(job['entity_id'])])
            s.repo.execute(c,'tasks__dispatch__2',(job['id'],))
    return len(jobs)

def recover_tasks(s):
    with s.repo.connect() as c:
        jobs=s.repo.all(c,'tasks__recover_tasks__1')
        for job in jobs:
            s.repo.execute(c,'tasks__recover_tasks__2',(job['id'],))
            s.repo.execute(c,'tasks__recover_tasks__3',(uuid4(),job['id'],Jsonb({'task_id':str(job['id'])})))
    return len(jobs)

@celery.task(name='ottovo.recover')
def recover(): return recover_tasks(default_service())

def run_replies(s):
    from zoneinfo import ZoneInfo
    with s.repo.connect() as c:
        jobs=s.repo.all(c,'tasks__run_replies__1')
        template=s.repo.one(c,'tasks__run_replies__2')
        if not template: return 0  # No fabricated approved content; alert on overdue backlog.
        count=0
        for job in jobs:
            current=now_utc()
            if current.astimezone(ZoneInfo(job['business_timezone'])).hour<7:
                s.repo.execute(c,'tasks__run_replies__5',(next_reply_slot(current,job['business_timezone']),job['note_id']))
                continue
            s.repo.execute(c,'tasks__run_replies__3',(uuid4(),job['note_id'],template['body']))
            s.repo.execute(c,'tasks__run_replies__4',(job['note_id'],))
            # In-app only. Push provider is disabled until consent and delivery-time quiet-hour guard are wired.
            count+=1
        return count

@celery.task(name='ottovo.reply')
def reply(): return run_replies(default_service())
