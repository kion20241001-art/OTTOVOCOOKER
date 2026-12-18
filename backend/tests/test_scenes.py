import hashlib
import subprocess
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timezone
from uuid import uuid4
import pytest
from pydantic import ValidationError
from app.errors import DomainError
from app.scenes import SceneCreate,life_clock
from app.video_validation import check_report,validate_video
from .conftest import headers,post

@pytest.fixture(scope='session')
def clip_bytes(tmp_path_factory):
    path=tmp_path_factory.mktemp('scene-fixture')/'test.mp4'
    subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=c=0x718774:s=270x480:r=30',
        '-t','12','-c:v','libx264','-pix_fmt','yuv420p','-threads','1','-metadata','comment=must be removed','-y',str(path)],check=True)
    return path.read_bytes()

def scene_body(data,slot=None,**values):
    if slot is None:slot=life_clock(datetime.now(timezone.utc),'Asia/Shanghai')[0]
    return {'operation_id':str(uuid4()),'ip_id':None,'slot':slot,'title':'测试生活片段','caption':'仅测试用',
        'moments':[],'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data),**values}

@pytest.fixture
def scene_env(env):
    with env['s'].repo.connect() as c:
        c.execute("UPDATE feature_flags SET enabled=true WHERE name='video_uploads'")
        c.execute("UPDATE users SET roles=ARRAY['content_ops','asset_reviewer'] WHERE id=%s",(env['users'][0],))
        c.execute("UPDATE users SET roles=ARRAY['asset_reviewer'] WHERE id=%s",(env['users'][1],))
    return env

def upload_scene(env,data,**values):
    made=post(env,'/admin/v1/life-scenes',scene_body(data,**values))
    assert made.status_code==200,made.text
    row=made.json();uploaded=env['client'].put(f"/admin/v1/life-scenes/{row['id']}/video",content=data,headers=headers(env))
    assert uploaded.status_code==200,uploaded.text
    return uploaded.json()

@pytest.mark.parametrize('hour,slot',[(0,0),(6,0),(7,1),(9,1),(10,2),(11,2),(12,3),(13,3),(14,4),(17,4),(18,5),(19,5),(20,6),(21,6),(22,7),(23,7)])
def test_eight_slot_boundaries(hour,slot):
    instant=datetime(2026,11,7,hour,tzinfo=timezone.utc)
    actual,minute,end=life_clock(instant,'UTC')
    assert actual==slot and minute==hour*60 and end>instant

def test_timezones_dst_and_invalid_zone():
    instant=datetime(2026,11,7,10,tzinfo=timezone.utc)
    assert life_clock(instant,'Asia/Shanghai')[0]==5
    assert life_clock(instant,'America/Los_Angeles')[0]==0
    for hour in (8,9,10):
        slot,_,end=life_clock(datetime(2026,11,1,hour,tzinfo=timezone.utc),'America/Los_Angeles')
        assert slot==0 and end>datetime(2026,11,1,hour,tzinfo=timezone.utc)
    with pytest.raises(DomainError):life_clock(instant,'../invalid')

def test_schedule_validation_and_unknown_fields(clip_bytes):
    for values in [dict(slot=8),dict(slot=5,moments=[{'minute':1200,'text':'off slot'}]),
        dict(slot=5,moments=[{'minute':1095,'text':'second'},{'minute':1080,'text':'first'}]),
        dict(owner_user_id=str(uuid4())),dict(title='   ')]:
        with pytest.raises(ValidationError):SceneCreate(**scene_body(clip_bytes,**values))

def test_real_decode_canonicalization(clip_bytes):
    report,video,poster=validate_video(clip_bytes)
    assert 10<=report['duration_seconds']<=15 and report['width']==270 and report['height']==480
    assert report['sha256']==hashlib.sha256(video).hexdigest() and video[4:8]==b'ftyp'
    assert poster.startswith(b'\xff\xd8') and b'must be removed' not in video
    for data in (b'fake.mp4',clip_bytes[:64],b'\x89PNG\r\n\x1a\n'+b'x'*200):
        with pytest.raises(DomainError):validate_video(data)

@pytest.mark.parametrize('duration,width,height,fps,codec',[(9,270,480,'30/1','h264'),(16,270,480,'30/1','h264'),(12,1920,1080,'30/1','h264'),(12,270,480,'60/1','h264'),(12,270,480,'30/1','hevc')])
def test_reject_unsupported_media_parameters(duration,width,height,fps,codec):
    with pytest.raises(ValueError):check_report({'format':{'duration':str(duration)},'streams':[{'codec_type':'video','codec_name':codec,'width':width,'height':height,'avg_frame_rate':fps}]})

def test_roles_idempotency_and_upload_ownership(scene_env,clip_bytes):
    e=scene_env;body=scene_body(clip_bytes)
    assert e['client'].post('/admin/v1/life-scenes',json=body,headers={'Idempotency-Key':str(uuid4())}).status_code==401
    assert post(e,'/admin/v1/life-scenes',body,user=1).status_code==403
    first=post(e,'/admin/v1/life-scenes',body).json()
    assert post(e,'/admin/v1/life-scenes',body).json()['id']==first['id']
    assert post(e,'/admin/v1/life-scenes',{**body,'title':'changed'}).status_code==409
    url=f"/admin/v1/life-scenes/{first['id']}/video"
    assert e['client'].put(url,content=clip_bytes,headers=headers(e,1)).status_code==403
    with e['s'].repo.connect() as c:c.execute("UPDATE users SET roles=ARRAY['content_ops'] WHERE id=%s",(e['users'][1],))
    assert e['client'].put(url,content=clip_bytes,headers=headers(e,1)).status_code==404
    assert e['client'].put(url,content=b'not video',headers=headers(e)).status_code==422
    assert e['client'].get('/life-scenes/current').json()['scene'] is None

def test_publish_range_tampering_and_unpublish(scene_env,clip_bytes):
    e=scene_env;row=upload_scene(e,clip_bytes);path=f"/admin/v1/life-scenes/{row['id']}"
    assert row['status']=='validated'
    assert post(e,path+'/publish',{'expected_version':row['version']}).status_code==403
    preview=e['client'].get(path+'/preview',headers=headers(e)).json()
    assert e['client'].get(preview['video_url']).status_code==200
    assert e['client'].get(preview['video_url'].replace('preview=1','preview=0')).status_code==404
    assert e['client'].get('/life-scenes/current').json()['scene'] is None
    published=post(e,path+'/publish',{'expected_version':row['version']},user=1)
    assert published.status_code==200,published.text
    active=e['client'].get('/life-scenes/current?tz=Asia%2FShanghai').json()['scene']
    assert active['id']==row['id']
    content=e['client'].get(active['video_url'],headers={'Range':'bytes=0-31'})
    assert content.status_code==206 and len(content.content)==32 and content.headers['content-type']=='video/mp4'
    assert content.headers['x-content-type-options']=='nosniff'
    changed=active['video_url'][:-1]+('0' if active['video_url'][-1]!='0' else '1')
    assert e['client'].get(changed).status_code==404
    assert e['client'].get(active['video_url']+'bad').status_code==422
    archived=post(e,path+'/archive',{'expected_version':published.json()['version']},user=1)
    assert archived.status_code==200
    assert e['client'].get(active['video_url']).status_code==404
    assert e['client'].get('/life-scenes/current').json()['scene'] is None

def test_personal_scene_requires_owned_character(scene_env,clip_bytes):
    e=scene_env;row=upload_scene(e,clip_bytes,ip_id=str(e['ip']))
    assert post(e,f"/admin/v1/life-scenes/{row['id']}/publish",{'expected_version':row['version']},user=1).status_code==200
    path=f"/me/life-scenes/current?ip_id={e['ip']}"
    assert e['client'].get(path).status_code==401
    assert e['client'].get(path,headers=headers(e)).status_code==403
    assert e['client'].get('/life-scenes/current').json()['scene'] is None
    with e['s'].repo.connect() as c:c.execute('INSERT INTO characters(id,owner_user_id,ip_id) VALUES(%s,%s,%s)',(uuid4(),e['users'][0],e['ip']))
    assert e['client'].get(path,headers=headers(e)).json()['scene']['id']==row['id']
    assert e['client'].get(path,headers=headers(e,1)).status_code==403

def test_concurrent_slot_replacement_and_stale_version(scene_env,clip_bytes):
    e=scene_env;a=upload_scene(e,clip_bytes);b=upload_scene(e,clip_bytes)
    def publish(row):return post(e,f"/admin/v1/life-scenes/{row['id']}/publish",{'expected_version':row['version']},user=1)
    with ThreadPoolExecutor(2) as pool:results=list(pool.map(publish,[a,b]))
    assert all(r.status_code==200 for r in results),[r.text for r in results]
    with e['s'].repo.connect() as c:assert c.execute("SELECT count(*) AS n FROM life_scenes WHERE status='published'").fetchone()['n']==1
    current=e['client'].get('/life-scenes/current').json()['scene']
    assert post(e,f"/admin/v1/life-scenes/{current['id']}/archive",{'expected_version':1},user=1).status_code==409

def test_bad_timezone_and_huge_content_length(scene_env,clip_bytes):
    e=scene_env;row=post(e,'/admin/v1/life-scenes',scene_body(clip_bytes)).json()
    assert e['client'].get('/life-scenes/current?tz=invalid').status_code==422
    assert e['client'].put(f"/admin/v1/life-scenes/{row['id']}/video",content=b'',headers={**headers(e),'Content-Length':'33554433'}).status_code==413


def test_video_kill_switch(scene_env,clip_bytes):
    e=scene_env;row=upload_scene(e,clip_bytes)
    preview=e['client'].get(f"/admin/v1/life-scenes/{row['id']}/preview",headers=headers(e)).json()
    with e['s'].repo.connect() as c:c.execute("UPDATE feature_flags SET enabled=false WHERE name='video_uploads'")
    for response in [e['client'].get('/life-scenes/current'),e['client'].get(preview['video_url']),
        post(e,'/admin/v1/life-scenes',scene_body(clip_bytes))]:
        assert response.status_code==404
        assert response.json()['error']['code']=='FEATURE_DISABLED'
        assert response.headers['cache-control']=='no-store'
