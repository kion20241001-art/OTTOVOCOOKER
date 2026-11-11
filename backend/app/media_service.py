import hashlib
import secrets
import time
from uuid import uuid4
from psycopg.types.json import Jsonb
from .config import MAX_UPLOAD_BYTES
from .errors import DomainError
from .sandbox import inspect_bytes
from .security import payload_hash

class MediaService:
    def __init__(self,service):
        self.s=service;self.repo=service.repo;self.storage=service.storage

    def ticket(self,media,owner):
        expiry=int(time.time())+90
        if self.s.settings.media_driver=='s3':
            return {'url':self.storage.upload_url(media['object_key'],media['expected_bytes']),'method':'PUT','expires_at_epoch':expiry}
        text=f"{media['id']}:{owner}:{expiry}"
        signature=self.s.secrets.digest('local_upload',text)
        return {'url':f"/dev/uploads/{media['id']}?expires={expiry}&ticket={signature}",'method':'PUT','expires_at_epoch':expiry}

    def refresh_ticket(self,c,owner,media_id):
        row=self.repo.owned(c,'media',media_id,owner)
        if row['status']!='uploading': raise DomainError('VERSION_CONFLICT')
        return self.ticket(row,owner)

    def create(self,c,owner,body):
        self.repo.execute(c,'media_service__create__1',(owner,))
        old=self.s.replay_operation(c,'media',owner,body)
        if old:
            if old['status']!='uploading': raise DomainError('VERSION_CONFLICT')
            task=self.repo.one(c,'media_service__create__4',(old['id'],))
            return {'media_id':str(old['id']),'task_id':str(task['id']),'upload':self.ticket(old,owner)}
        if not 0<body['bytes']<=MAX_UPLOAD_BYTES: raise DomainError('VALIDATION_ERROR',422)
        media,task=uuid4(),uuid4();key=f'quarantine/{owner}/{media}/original'
        self.repo.execute(c,'media_service__create__2',
                  (media,owner,body['operation_id'],payload_hash(body),body['purpose'],key,body['bytes'],body['sha256']))
        self.repo.execute(c,'media_service__create__3',(task,owner,media))
        row=self.repo.owned(c,'media',media,owner)
        return {'media_id':str(media),'task_id':str(task),'upload':self.ticket(row,owner)}

    def local_put(self,c,owner,media_id,expires,ticket,data):
        if self.s.settings.environment=='production' or self.s.settings.media_driver!='local': raise DomainError('NOT_FOUND',404)
        row=self.repo.owned(c,'media',media_id,owner,True)
        expected=self.s.secrets.digest('local_upload',f'{media_id}:{owner}:{expires}')
        if expires<int(time.time()) or expires>int(time.time())+95 or not secrets.compare_digest(ticket,expected):
            raise DomainError('FORBIDDEN',403)
        if row['status']!='uploading': raise DomainError('VERSION_CONFLICT')
        if len(data)!=row['expected_bytes'] or hashlib.sha256(data).hexdigest()!=row['expected_sha256']:
            raise DomainError('MEDIA_REJECTED',422)
        self.storage.write(row['object_key'],data)
        return {'uploaded':True}

    def complete(self,c,owner,media_id):
        row=self.repo.owned(c,'media',media_id,owner,True)
        task=self.repo.one(c,'media_service__complete__1',(media_id,))
        if row['status']!='uploading': return {'media_id':str(media_id),'status':row['status'],'task_id':str(task['id'])}
        try:
            data=self.storage.read(row['object_key'])
            if len(data)!=row['expected_bytes'] or hashlib.sha256(data).hexdigest()!=row['expected_sha256']:
                raise ValueError('identity mismatch')
            report,_=inspect_bytes(data,'image')
        except Exception as exc:
            # Persist refusal without ever passing accepted. Do not disclose decoder errors.
            self.repo.execute(c,'media_service__complete__4',(Jsonb({'rejected':True,'reason_code':getattr(exc,'reason_code',type(exc).__name__)}),media_id))
            self.repo.execute(c,'media_service__complete__5',(task['id'],))
            return {'media_id':str(media_id),'task_id':str(task['id']),'status':'rejected','error_code':'MEDIA_REJECTED'}
        accepted_key=f"accepted/{owner}/{media_id}/{row['expected_sha256']}.original"
        self.storage.write(accepted_key,data)  # Deterministic, immutable content identity, not the mutable quarantine key.
        self.repo.execute(c,'media_service__complete__2',(accepted_key,Jsonb(report),media_id))
        self.repo.execute(c,'media_service__complete__3',(task['id'],))
        return {'media_id':str(media_id),'task_id':str(task['id']),'status':'accepted'}

    def submit(self,c,owner,body):
        media=self.repo.owned(c,'media',body['media_id'],owner)
        memory=self.repo.owned(c,'memories',body['memory_id'],owner,True)
        if media['status']!='accepted' or memory['media_id']!=media['id'] or memory['deleted_at']:
            raise DomainError('MEDIA_NOT_READY')
        task=self.repo.one(c,'media_service__submit__1',(media['id'],))
        if task['target_memory_id'] and task['target_memory_id']!=memory['id']: raise DomainError('IDEMPOTENCY_CONFLICT')
        if task['status']=='accepted':
            self.repo.execute(c,'media_service__submit__2',(memory['id'],task['id']))
            self.repo.execute(c,'media_service__submit__3',(task['id'],memory['id']))
            self.repo.execute(c,'media_service__submit__4',(uuid4(),task['id'],Jsonb({'task_id':str(task['id'])})))
        return {'task_id':str(task['id']),'status':'queued' if task['status']=='accepted' else task['status'],'cancellable':False}

    def download(self,c,owner,media_id):
        row=self.repo.owned(c,'media',media_id,owner)
        if row['status']!='accepted': raise DomainError('MEDIA_NOT_READY')
        if self.s.settings.media_driver=='s3':
            return {'url':self.storage.download_url(row['accepted_key']),'expires_in':60}
        expiry=int(time.time())+60
        sig=self.s.secrets.digest('local_download',f'{media_id}:{owner}:{expiry}')
        return {'url':f'/dev/downloads/{media_id}?expires={expiry}&signature={sig}','expires_in':60}

    def local_download(self,c,media_id,expires,signature):
        if self.s.settings.environment=='production' or self.s.settings.media_driver!='local': raise DomainError('NOT_FOUND',404)
        row=self.repo.one(c,'media_service__local_download__1',(media_id,))
        if not row or expires<int(time.time()) or expires>int(time.time())+65: raise DomainError('NOT_FOUND',404)
        expected=self.s.secrets.digest('local_download',f"{media_id}:{row['owner_user_id']}:{expires}")
        if not secrets.compare_digest(signature,expected): raise DomainError('NOT_FOUND',404)
        return self.storage.read(row['accepted_key'])
