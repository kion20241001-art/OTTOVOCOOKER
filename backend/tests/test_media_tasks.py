import hashlib
import io
import zipfile
from datetime import datetime,timezone,timedelta
from uuid import uuid4
from PIL import Image
import pytest
from .conftest import post,headers
from app.sandbox import inspect_bytes
from worker.tasks import run_task,recover_tasks

pytestmark=pytest.mark.postgres

def upload(env,data=None):
    if data is None:
        b=io.BytesIO();Image.new('RGB',(48,32),'#82917a').save(b,format='PNG');data=b.getvalue()
    r=post(env,'/media/uploads',{'operation_id':str(uuid4()),'purpose':'meal','bytes':len(data),'sha256':hashlib.sha256(data).hexdigest(),'declared_content_type':'image/jpeg'})
    assert r.status_code==200,r.text
    response=r.json()
    put=env['client'].put(response['upload']['url'],content=data,headers=headers(env))
    assert put.status_code==200,put.text
    return response

def completed(env):
    r=upload(env)
    done=post(env,'/media/'+r['media_id']+'/complete',{})
    assert done.json()['status']=='accepted',done.text
    meal=post(env,'/meals',{'operation_id':str(uuid4()),'media_id':r['media_id'],'eaten_at':datetime.now(timezone.utc).isoformat()}).json()
    return r,meal

def test_U19_idor_read_modify_sign_download(env):
    r,meal=completed(env)
    assert post(env,'/generation-tasks',{'media_id':r['media_id'],'memory_id':meal['memory_id']}).status_code==200
    for path in ['/media/'+r['media_id'],'/memories/'+meal['memory_id'],'/generation-tasks/'+r['task_id']]:
        assert env['client'].get(path,headers=headers(env,1)).status_code==404
    for path,body in [('/media/'+r['media_id']+'/complete',{}),('/media/'+r['media_id']+'/download-url',{}),('/memories/'+meal['memory_id']+'/delete',{'expected_version':0}),('/generation-tasks',{'media_id':r['media_id'],'memory_id':meal['memory_id']})]:
        assert post(env,path,body,1).status_code==404
    assert post(env,'/generation-tasks',{'media_id':r['media_id'],'memory_id':meal['memory_id'],'owner_user_id':str(env['users'][0])},1).status_code==422
    assert env['client'].get('/dev/downloads/'+r['media_id']+'?expires=9999999999&signature=guessed').status_code==404

def test_U20_invalid_upload_is_never_accepted(env):
    r=upload(env,b'not an image despite the file name and Content-Type')
    done=post(env,'/media/'+r['media_id']+'/complete',{})
    assert done.json()['status']=='rejected'
    task=env['client'].get('/generation-tasks/'+r['task_id'],headers=headers(env)).json()
    assert task['status']=='failed'
    with env['s'].repo.connect() as c:
        states=c.execute('SELECT status FROM task_events WHERE task_id=%s ORDER BY id',(r['task_id'],)).fetchall()
        assert [row['status'] for row in states]==['uploading','failed']
        assert c.execute('SELECT accepted_key FROM media WHERE id=%s',(r['media_id'],)).fetchone()['accepted_key'] is None

def test_U12_worker_replay_result_once(env):
    r,meal=completed(env)
    assert post(env,'/generation-tasks',{'media_id':r['media_id'],'memory_id':meal['memory_id']}).status_code==200
    assert run_task(r['task_id'],env['s'])=='succeeded'
    assert run_task(r['task_id'],env['s'])=='ignored'
    with env['s'].repo.connect() as c:
        assert c.execute('SELECT count(*) FROM task_outputs WHERE task_id=%s',(r['task_id'],)).fetchone()['count']==1
        assert c.execute('SELECT count(*) FROM memories WHERE task_id=%s',(r['task_id'],)).fetchone()['count']==1
        assert [v['status'] for v in c.execute('SELECT status FROM task_events WHERE task_id=%s ORDER BY id',(r['task_id'],)).fetchall()]==['uploading','accepted','queued','running','succeeded']

def test_quarantine_overwrite_cannot_change_accepted_input(env):
    r,meal=completed(env)
    with env['s'].repo.connect() as c:
        row=c.execute('SELECT * FROM media WHERE id=%s',(r['media_id'],)).fetchone()
        env['s'].storage.write(row['object_key'],b'overwritten')
        assert hashlib.sha256(env['s'].storage.read(row['accepted_key'])).hexdigest()==row['expected_sha256']
    post(env,'/generation-tasks',{'media_id':r['media_id'],'memory_id':meal['memory_id']})
    assert run_task(r['task_id'],env['s'])=='succeeded'
