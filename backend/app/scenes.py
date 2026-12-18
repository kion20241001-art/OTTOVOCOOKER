"""Short life scenes: authenticated publishing, eight local-time slots, signed playback."""
import asyncio
import hashlib
import hmac
import time
from datetime import datetime,timedelta,timezone
from uuid import UUID,uuid4
from zoneinfo import ZoneInfo,ZoneInfoNotFoundError
from fastapi import Depends,Header,Query,Request
from fastapi.responses import FileResponse,RedirectResponse
from pydantic import Field,model_validator
from psycopg.types.json import Jsonb
from starlette.concurrency import run_in_threadpool
from .admin_service import AdminService
from .config import LIFE_SLOT_HOURS
from .errors import DomainError
from .models import StrictModel,Version
from .security import payload_hash
from .video_validation import MAX_VIDEO_BYTES,validate_video

SLOTS=('深夜休息','早安厨房','午前准备','午间开饭','午后日常','晚饭时间','晚间收拾','睡前陪伴')

def life_clock(instant,tz):
    try: local=instant.astimezone(ZoneInfo(tz))
    except (ZoneInfoNotFoundError,ValueError): raise DomainError('VALIDATION_ERROR',422) from None
    slot=max(i for i,hour in enumerate(LIFE_SLOT_HOURS) if local.hour>=hour)
    end=(local+timedelta(days=1)).replace(hour=0,minute=0,second=0,microsecond=0) if slot==7 else local.replace(hour=LIFE_SLOT_HOURS[slot+1],minute=0,second=0,microsecond=0)
    return slot,local.hour*60+local.minute,end.astimezone(timezone.utc)

class Moment(StrictModel):
    minute:int=Field(ge=0,lt=1440)
    text:str=Field(min_length=1,max_length=100)

class SceneCreate(StrictModel):
    operation_id:UUID
    ip_id:UUID|None=None
    slot:int=Field(ge=0,le=7)
    title:str=Field(min_length=1,max_length=40,pattern=r'\S')
    caption:str=Field(default='',max_length=160)
    moments:list[Moment]=Field(default_factory=list,max_length=3)
    sha256:str=Field(pattern=r'^[a-f0-9]{64}$')
    bytes:int=Field(gt=0,le=MAX_VIDEO_BYTES)

    @model_validator(mode='after')
    def times_in_slot(self):
        start=LIFE_SLOT_HOURS[self.slot]*60
        end=(LIFE_SLOT_HOURS[self.slot+1] if self.slot<7 else 24)*60
        minutes=[m.minute for m in self.moments]
        if minutes!=sorted(set(minutes)) or any(not start<=m<end for m in minutes):
            raise ValueError('moments must be ordered, unique and inside the selected slot')
        return self

def summary(row):
    return {key:row[key] for key in ('id','ip_id','slot','title','caption','moments','status','report','version','created_by','created_at')}

class Scenes:
    def __init__(self,s): self.s=s;self.repo=s.repo;self.admin=AdminService(s)

    def require_author(self,user):
        self.admin.require(user,{'content_ops'})
        with self.repo.connect() as c:self.repo.feature(c,'video_uploads')
        if not self.s.auth_rate_allowed('video:'+str(user['id'])): raise DomainError('RATE_LIMITED',429)

    def create(self,c,user,b):
        old=c.execute('SELECT * FROM life_scenes WHERE created_by=%s AND operation_id=%s',(user['id'],b['operation_id'])).fetchone()
        if old:
            expected={k:b[k] for k in ('ip_id','slot','title','caption','moments')}
            actual={k:old[k] for k in expected}
            if payload_hash(expected)!=payload_hash(actual) or old['source_sha256']!=b['sha256'] or old['source_bytes']!=b['bytes']:
                raise DomainError('IDEMPOTENCY_CONFLICT')
            return summary(old)
        if b['ip_id'] and not c.execute('SELECT 1 FROM ips WHERE id=%s',(b['ip_id'],)).fetchone():
            raise DomainError('VALIDATION_ERROR',422)
        row=c.execute('''INSERT INTO life_scenes(id,operation_id,created_by,ip_id,slot,title,caption,moments,source_sha256,source_bytes)
            VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *''',
            (uuid4(),b['operation_id'],user['id'],b['ip_id'],b['slot'],b['title'],b['caption'],Jsonb(b['moments']),b['sha256'],b['bytes'])).fetchone()
        self.admin.audit(c,user,'life_scene.create',row['id'])
        return summary(row)

    def owned_upload(self,user,scene_id):
        self.require_author(user)
        with self.repo.connect() as c:
            if not c.execute('SELECT 1 FROM life_scenes WHERE id=%s AND created_by=%s',(scene_id,user['id'])).fetchone():
                raise DomainError('NOT_FOUND',404)

    def upload(self,user,scene_id,data):
        with self.repo.connect() as c:
            c.execute("SET LOCAL lock_timeout='3s'")
            row=c.execute('SELECT * FROM life_scenes WHERE id=%s AND created_by=%s FOR UPDATE',(scene_id,user['id'])).fetchone()
            if not row: raise DomainError('NOT_FOUND',404)
            if len(data)!=row['source_bytes'] or hashlib.sha256(data).hexdigest()!=row['source_sha256']:
                raise DomainError('VIDEO_REJECTED',422)
            if row['status']!='draft': return summary(row)
            report,video,poster=validate_video(data)
            base=f"life-scenes/{scene_id}/{report['sha256']}"
            self.s.storage.write(base+'.mp4',video);self.s.storage.write(base+'.jpg',poster)
            row=c.execute('''UPDATE life_scenes SET status='validated',video_key=%s,poster_key=%s,report=%s,version=version+1
                WHERE id=%s RETURNING *''',(base+'.mp4',base+'.jpg',Jsonb(report),scene_id)).fetchone()
            self.admin.audit(c,user,'life_scene.upload_validated',scene_id)
            return summary(row)

    def change(self,c,user,scene_id,version,publish):
        self.repo.feature(c,'video_uploads')
        row=c.execute('SELECT * FROM life_scenes WHERE id=%s FOR UPDATE',(scene_id,)).fetchone()
        if not row: raise DomainError('NOT_FOUND',404)
        if row['version']!=version: raise DomainError('VERSION_CONFLICT')
        if publish and (row['created_by']==user['id'] or row['status'] not in ('validated','archived')):
            raise DomainError('FORBIDDEN' if row['created_by']==user['id'] else 'VERSION_CONFLICT',403 if row['created_by']==user['id'] else 409)
        if not publish and row['status']=='draft': raise DomainError('VERSION_CONFLICT')
        c.execute('SELECT pg_advisory_xact_lock(hashtextextended(%s,0))',(str(row['ip_id'])+':'+str(row['slot']),))
        if publish:
            c.execute("UPDATE life_scenes SET status='archived',version=version+1 WHERE ip_id IS NOT DISTINCT FROM %s AND slot=%s AND status='published'",(row['ip_id'],row['slot']))
        row=c.execute('UPDATE life_scenes SET status=%s,published_by=%s,version=version+1 WHERE id=%s RETURNING *',
            ('published' if publish else 'archived',user['id'] if publish else row['published_by'],scene_id)).fetchone()
        self.admin.audit(c,user,'life_scene.publish' if publish else 'life_scene.archive',scene_id)
        return summary(row)

    def signed_url(self,row,variant,preview=False):
        expires=int(time.time())+300
        text=f"{row['id']}:{variant}:{int(preview)}:{expires}"
        sig=self.s.secrets.digest('scene_media',text)
        return f"/life-scenes/{row['id']}/{variant}?expires={expires}&preview={int(preview)}&signature={sig}"

    def current(self,tz,ip_id=None,user=None):
        now=datetime.now(timezone.utc);slot,minute,end=life_clock(now,tz)
        with self.repo.connect() as c:
            self.repo.feature(c,'video_uploads')
            if ip_id and (not user or not c.execute('SELECT 1 FROM characters WHERE owner_user_id=%s AND ip_id=%s',(user['id'],ip_id)).fetchone()):
                raise DomainError('FORBIDDEN',403)
            row=c.execute("SELECT * FROM life_scenes WHERE ip_id IS NOT DISTINCT FROM %s AND slot=%s AND status='published'",(ip_id,slot)).fetchone()
        scene=None
        if row:
            scene={k:row[k] for k in ('id','slot','title','caption','moments','version','report')}
            scene.update(video_url=self.signed_url(row,'video'),poster_url=self.signed_url(row,'poster'))
            scene['moments']=[m for m in scene['moments'] if m['minute']<=minute]
        return {'scene':scene,'slot':slot,'slot_name':SLOTS[slot],'is_demo':ip_id is None,
            'server_time':now,'timezone':tz,'next_refresh_at':min(end,now+timedelta(seconds=60))}

    def media(self,scene_id,variant,expires,preview,signature):
        current=int(time.time());text=f'{scene_id}:{variant}:{int(preview)}:{expires}'
        if not current<=expires<=current+300 or not hmac.compare_digest(signature,self.s.secrets.digest('scene_media',text)):
            raise DomainError('NOT_FOUND',404)
        with self.repo.connect() as c:
            self.repo.feature(c,'video_uploads')
            row=c.execute('SELECT * FROM life_scenes WHERE id=%s',(scene_id,)).fetchone()
        if not row or (row['status']!='published' and not preview) or row['status']=='draft': raise DomainError('NOT_FOUND',404)
        key=row['video_key' if variant=='video' else 'poster_key'];mime='video/mp4' if variant=='video' else 'image/jpeg'
        if self.s.settings.media_driver=='local':
            return FileResponse(self.s.storage.path(key),media_type=mime,headers={'Referrer-Policy':'no-referrer'})
        return RedirectResponse(self.s.storage.download_url(key,content_type=mime,seconds=300),status_code=307)

def register_scenes(app,s,auth,write):
    scenes=Scenes(s);app.state.scenes=scenes
    @app.get('/life-scenes/current')
    def current(tz:str=Query(default='Asia/Shanghai',max_length=100)):
        return scenes.current(tz)

    @app.get('/me/life-scenes/current')
    def personal(ip_id:UUID,tz:str=Query(default='Asia/Shanghai',max_length=100),user=Depends(auth)):
        return scenes.current(tz,ip_id,user)

    @app.get('/admin/v1/session')
    def session(user=Depends(auth)):
        scenes.admin.require(user,{'content_ops','asset_reviewer','auditor'})
        return {'id':user['id'],'roles':user['roles']}

    @app.get('/admin/v1/life-scenes')
    def listing(user=Depends(auth),offset:int=Query(default=0,ge=0,le=10000)):
        scenes.admin.require(user,{'content_ops','asset_reviewer','auditor'})
        with s.repo.connect() as c:
            rows=c.execute('SELECT * FROM life_scenes ORDER BY created_at DESC,id LIMIT 100 OFFSET %s',(offset,)).fetchall()
            ips=c.execute('SELECT id,name FROM ips ORDER BY name LIMIT 200').fetchall()
        return {'items':[summary(r) for r in rows],'ips':ips,'slots':SLOTS}

    @app.post('/admin/v1/life-scenes')
    def create(body:SceneCreate,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        scenes.require_author(user)
        b=body.model_dump(mode='json')
        return write(user,'scene_create',key,b,lambda c:scenes.create(c,user,b))

    @app.put('/admin/v1/life-scenes/{scene_id}/video')
    async def upload(scene_id:UUID,request:Request,user=Depends(auth)):
        await run_in_threadpool(scenes.owned_upload,user,scene_id)
        length=request.headers.get('content-length')
        if length and (not length.isdecimal() or int(length)>MAX_VIDEO_BYTES): raise DomainError('VIDEO_REJECTED',413)
        data=bytearray()
        try:
            async with asyncio.timeout(30):
                async for chunk in request.stream():
                    if len(data)+len(chunk)>MAX_VIDEO_BYTES: raise DomainError('VIDEO_REJECTED',413)
                    data.extend(chunk)
        except TimeoutError: raise DomainError('VIDEO_REJECTED',408) from None
        return await run_in_threadpool(scenes.upload,user,scene_id,bytes(data))

    @app.post('/admin/v1/life-scenes/{scene_id}/publish')
    def publish(scene_id:UUID,body:Version,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        scenes.admin.require(user,{'asset_reviewer'})
        return write(user,'scene_publish:'+str(scene_id),key,body.model_dump(),lambda c:scenes.change(c,user,scene_id,body.expected_version,True))

    @app.post('/admin/v1/life-scenes/{scene_id}/archive')
    def archive(scene_id:UUID,body:Version,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        scenes.admin.require(user,{'asset_reviewer'})
        return write(user,'scene_archive:'+str(scene_id),key,body.model_dump(),lambda c:scenes.change(c,user,scene_id,body.expected_version,False))

    @app.get('/admin/v1/life-scenes/{scene_id}/preview')
    def preview(scene_id:UUID,user=Depends(auth)):
        scenes.admin.require(user,{'content_ops','asset_reviewer','auditor'})
        with s.repo.connect() as c:
            row=c.execute("SELECT * FROM life_scenes WHERE id=%s AND status<>'draft'",(scene_id,)).fetchone()
        if not row: raise DomainError('NOT_FOUND',404)
        return {'video_url':scenes.signed_url(row,'video',True),'poster_url':scenes.signed_url(row,'poster',True)}

    @app.get('/life-scenes/{scene_id}/{variant}')
    def media(scene_id:UUID,variant:str,expires:int,signature:str=Query(max_length=64),preview:bool=False):
        if variant not in ('video','poster'): raise DomainError('NOT_FOUND',404)
        return scenes.media(scene_id,variant,expires,preview,signature)
