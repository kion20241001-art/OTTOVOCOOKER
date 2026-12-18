from uuid import UUID
from fastapi import Depends,Header,Request
from pydantic import Field
from .models import StrictModel,Empty
from .admin_service import AdminService
from .config import MODEL_SECURITY_MAX_BYTES
from .errors import DomainError

class AssetCreate(StrictModel):
    sha256:str=Field(pattern=r'^[a-f0-9]{64}$')
    geometry_hash:str=Field(pattern=r'^[a-f0-9]{64}$')
    bytes:int=Field(gt=0,le=MODEL_SECURITY_MAX_BYTES)
class Measurement(StrictModel):
    sale_style_id:UUID
    version:int=Field(gt=0)
    measurements_mm:dict[str,str]
    evidence_ref:str=Field(min_length=1,max_length=200)
class AssetApproval(StrictModel):
    geometry_report_ref:str=Field(min_length=1,max_length=200)
    device_report_ref:str=Field(min_length=1,max_length=200)
class ReleaseCreate(StrictModel):
    sale_style_id:UUID
    version:int=Field(gt=0)
    android_asset_id:UUID
    measurement_id:UUID
    material_variant:str=Field(min_length=1,max_length=100)

def register_admin(app,s,auth,write):
    a=AdminService(s)
    @app.get('/admin/v1/assets')
    def assets(user=Depends(auth)): return a.assets(user)
    @app.get('/admin/v1/tasks/manual')
    def tasks(user=Depends(auth)): return a.tasks(user)
    @app.post('/admin/v1/assets')
    def create(body:AssetCreate,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        b=body.model_dump(mode='json');return write(user,'asset_create',key,b,lambda c:a.asset_create(c,user,b))
    @app.put('/admin/v1/assets/{asset_id}/bytes')
    async def upload(asset_id:UUID,request:Request,user=Depends(auth)):
        a.require(user,{'asset_maker'})
        data=bytearray()
        async for chunk in request.stream():
            data.extend(chunk)
            if len(data)>MODEL_SECURITY_MAX_BYTES: raise DomainError('MEDIA_REJECTED',413)
        return s.transaction(lambda c:a.asset_put(c,user,asset_id,bytes(data)))
    @app.post('/admin/v1/assets/{asset_id}/validate')
    def validate(asset_id:UUID,body:Empty,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        return write(user,'asset_validate:'+str(asset_id),key,{},lambda c:a.asset_validate(c,user,asset_id))
    @app.post('/admin/v1/measurements')
    def measurement(body:Measurement,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        b=body.model_dump(mode='json');return write(user,'measurement_create',key,b,lambda c:a.measure(c,user,b))
    @app.post('/admin/v1/assets/{asset_id}/approve')
    def approve(asset_id:UUID,body:AssetApproval,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        b=body.model_dump(mode='json');return write(user,'asset_approve:'+str(asset_id),key,b,lambda c:a.approve_asset(c,user,asset_id,b))
    @app.post('/admin/v1/releases')
    def release(body:ReleaseCreate,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        b=body.model_dump(mode='json');return write(user,'release_create',key,b,lambda c:a.release_create(c,user,b))
    @app.post('/admin/v1/releases/{release_id}/approve')
    def release_approve(release_id:UUID,body:Empty,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        return write(user,'release_approve:'+str(release_id),key,{},lambda c:a.release_approve(c,user,release_id))
    @app.post('/admin/v1/releases/{release_id}/publish')
    def publish(release_id:UUID,body:Empty,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        return write(user,'release_publish:'+str(release_id),key,{},lambda c:a.release_publish(c,user,release_id))
