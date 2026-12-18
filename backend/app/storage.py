import hashlib
import os
import tempfile
from pathlib import Path
from .config import MAX_UPLOAD_BYTES

class LocalStorage:
    def __init__(self,root):
        self.root=Path(root).resolve()
        self.root.mkdir(parents=True,exist_ok=True,mode=0o700)

    def path(self,key):
        p=(self.root/key).resolve()
        if not p.is_relative_to(self.root) or p==self.root:
            raise ValueError('invalid object key')
        return p

    def read(self,key,limit=MAX_UPLOAD_BYTES):
        with self.path(key).open('rb') as f:
            data=f.read(limit+1)
        if len(data)>limit:
            raise ValueError('object too large')
        return data

    def write(self,key,data):
        p=self.path(key);p.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
        fd,name=tempfile.mkstemp(dir=p.parent)
        try:
            with os.fdopen(fd,'wb') as f:
                f.write(data)
            os.replace(name,p)
        finally:
            if os.path.exists(name): os.unlink(name)

class S3Storage:
    def __init__(self):
        import boto3
        self.bucket=os.environ['S3_BUCKET']
        self.client=boto3.client('s3',endpoint_url=os.getenv('S3_ENDPOINT_URL') or None)

    def read(self,key,limit=MAX_UPLOAD_BYTES):
        obj=self.client.get_object(Bucket=self.bucket,Key=key)
        try:
            if obj['ContentLength']>limit: raise ValueError('object too large')
            data=obj['Body'].read(limit+1)
            if len(data)>limit: raise ValueError('object too large')
            return data
        finally: obj['Body'].close()

    def write(self,key,data):
        self.client.put_object(Bucket=self.bucket,Key=key,Body=data,
                              ServerSideEncryption='AES256',ContentType='application/octet-stream',
                              Metadata={'sha256':hashlib.sha256(data).hexdigest()})

    def upload_url(self,key,size):
        return self.client.generate_presigned_url('put_object',Params={'Bucket':self.bucket,'Key':key,'ContentLength':size},ExpiresIn=90)

    def download_url(self,key,content_type=None,seconds=60):
        params={'Bucket':self.bucket,'Key':key}
        if content_type: params['ResponseContentType']=content_type
        return self.client.generate_presigned_url('get_object',Params=params,ExpiresIn=seconds)

def make_storage(settings):
    return S3Storage() if settings.media_driver=='s3' else LocalStorage(settings.media_root)
