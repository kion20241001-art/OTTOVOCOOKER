import hashlib
from uuid import uuid4
from psycopg.types.json import Jsonb
from .errors import DomainError
from .sandbox import inspect_bytes
from .services import quantity

ROLES={'admin','product_ops','asset_maker','asset_reviewer','content_ops','support','auditor'}
MEASUREMENT_FIELDS={'inner_rim_diameter','outer_rim_diameter','base_contact_diameter','body_height_without_lid','total_height_with_lid','max_width_with_handles','max_depth','lid_diameter','knob_height'}

class AdminService:
    def __init__(self,s): self.s=s;self.repo=s.repo

    def require(self,user,roles):
        if self.s.settings.environment=='production':
            # Production admin requires a verified MFA/OIDC session, not a client Boolean.
            raise DomainError('PROVIDER_UNAVAILABLE',503)
        if not set(user['roles']) & set(roles): raise DomainError('FORBIDDEN',403)

    def audit(self,c,user,action,entity):
        self.repo.execute(c,'admin_service__audit__1',(user['id'],action,entity))

    def assets(self,user):
        self.require(user,{'asset_maker','asset_reviewer','auditor'})
        with self.repo.connect() as c:
            return {'items':self.repo.all(c,'admin_service__assets__1')}

    def asset_create(self,c,user,b):
        self.require(user,{'asset_maker'})
        asset=uuid4();key=f"asset-quarantine/{user['id']}/{asset}/source.glb"
        self.repo.execute(c,'admin_service__asset_create__1',(asset,user['id'],key,b['sha256'],b['geometry_hash'],user['id']))
        self.audit(c,user,'asset.create',asset)
        result={'asset_id':str(asset),'status':'draft'}
        if self.s.settings.media_driver=='s3': result['upload_url']=self.s.storage.upload_url(key,b['bytes'])
        else: result['development_upload_path']=f'/admin/v1/assets/{asset}/bytes'
        return result

    def asset_put(self,c,user,asset_id,data):
        self.require(user,{'asset_maker'})
        asset=self.repo.one(c,'admin_service__asset_put__1',(asset_id,user['id']))
        if not asset: raise DomainError('NOT_FOUND',404)
        if self.s.settings.environment=='production' or self.s.settings.media_driver!='local': raise DomainError('NOT_FOUND',404)
        if asset['status']!='draft' or hashlib.sha256(data).hexdigest()!=asset['sha256']: raise DomainError('MEDIA_REJECTED',422)
        self.s.storage.write(asset['object_key'],data)
        return {'uploaded':True}

    def asset_validate(self,c,user,asset_id):
        self.require(user,{'asset_maker'})
        asset=self.repo.one(c,'admin_service__asset_validate__1',(asset_id,user['id']))
        if not asset: raise DomainError('NOT_FOUND',404)
        if asset['status']!='draft': raise DomainError('VERSION_CONFLICT')
        try:
            data=self.s.storage.read(asset['object_key'],50*1024*1024)
            if hashlib.sha256(data).hexdigest()!=asset['sha256']: raise ValueError('hash')
            report,_=inspect_bytes(data,'glb')
        except Exception:
            self.repo.execute(c,'admin_service__asset_validate__3',(Jsonb({'rejected':True}),asset_id))
            return {'asset_id':str(asset_id),'status':'rejected'}
        key=f"approved-inputs/{asset_id}/{asset['sha256']}.glb"
        self.s.storage.write(key,data)
        self.repo.execute(c,'admin_service__asset_validate__2',(key,Jsonb(report),asset_id))
        self.audit(c,user,'asset.validate',asset_id)
        return {'asset_id':str(asset_id),'status':'validated','report':report}

    def measure(self,c,user,b):
        self.require(user,{'asset_reviewer'})
        if not MEASUREMENT_FIELDS<=b['measurements_mm'].keys(): raise DomainError('MODEL_DIMENSION_MISMATCH')
        values={k:quantity(v) for k,v in b['measurements_mm'].items()}
        if any(v<=0 for v in values.values()): raise DomainError('MODEL_DIMENSION_MISMATCH')
        measurement=uuid4()
        self.repo.execute(c,'admin_service__measure__1',(measurement,b['sale_style_id'],b['version'],Jsonb(values),user['id'],b['evidence_ref']))
        self.audit(c,user,'measurement.confirm',measurement)
        return {'measurement_id':str(measurement)}

    def approve_asset(self,c,user,asset_id,b):
        self.require(user,{'asset_reviewer'})
        asset=self.repo.one(c,'admin_service__approve_asset__1',(asset_id,))
        if not asset: raise DomainError('NOT_FOUND',404)
        if asset['uploaded_by']==user['id']: raise DomainError('FORBIDDEN',403)
        if asset['status']!='validated' or not b['device_report_ref'] or not b['geometry_report_ref']:
            raise DomainError('MODEL_DIMENSION_MISMATCH')
        # Reports are independent human sign-offs. Auto-parser success never asserts dimensions.
        report=dict(asset['validation_report']);report.update({'geometry_report_ref':b['geometry_report_ref'],'device_report_ref':b['device_report_ref'],'human_reviewer':str(user['id'])})
        self.repo.execute(c,'admin_service__approve_asset__2',(user['id'],Jsonb(report),asset_id))
        self.audit(c,user,'asset.approve',asset_id)
        return {'asset_id':str(asset_id),'status':'approved'}

    def release_create(self,c,user,b):
        self.require(user,{'asset_maker'})
        asset=self.repo.one(c,'admin_service__release_create__1',(b['android_asset_id'],))
        measure=self.repo.one(c,'admin_service__release_create__2',(b['measurement_id'],b['sale_style_id']))
        if not asset or not measure: raise DomainError('MODEL_DIMENSION_MISMATCH')
        release=uuid4()
        manifest={'release_id':str(release),'sale_style_id':str(b['sale_style_id']),'manifest_version':b['version'],'geometry_version':asset['geometry_hash'],
                  'material_variant':b['material_variant'],'source_unit':'mm','runtime_unit':'m','measurements_mm':measure['measurements_mm'],
                  'local_scale':[1,1,1],'origin':'bottom_contact_center','contact_plane_y_m':0,'ar_ready':True}
        self.repo.execute(c,'admin_service__release_create__3',(release,b['sale_style_id'],b['version'],asset['id'],measure['id'],b['material_variant'],Jsonb(manifest),user['id']))
        self.audit(c,user,'release.create',release)
        return {'release_id':str(release),'status':'draft'}

    def release_approve(self,c,user,release_id):
        self.require(user,{'asset_reviewer'})
        row=self.repo.one(c,'admin_service__release_approve__1',(release_id,))
        if not row: raise DomainError('NOT_FOUND',404)
        if row['created_by']==user['id']: raise DomainError('FORBIDDEN',403)
        if row['status']!='draft': raise DomainError('VERSION_CONFLICT')
        self.repo.execute(c,'admin_service__release_approve__2',(user['id'],release_id))
        self.audit(c,user,'release.approve',release_id)
        return {'release_id':str(release_id),'status':'approved'}

    def release_publish(self,c,user,release_id):
        self.require(user,{'product_ops'})
        self.repo.feature(c,'ar_device_release')
        row=self.repo.one(c,'admin_service__release_publish__1',(release_id,))
        if not row or not row['approved_by']: raise DomainError('MODEL_DIMENSION_MISMATCH')
        # Same call also implements atomic rollback to a previous approved immutable version.
        self.repo.execute(c,'admin_service__release_publish__2',(release_id,))
        self.repo.execute(c,'admin_service__release_publish__3',(release_id,row['sale_style_id']))
        self.audit(c,user,'release.publish_or_rollback',release_id)
        return {'release_id':str(release_id),'status':'published'}

    def tasks(self,user):
        self.require(user,{'auditor','admin'})
        with self.repo.connect() as c:
            return {'items':self.repo.all(c,'admin_service__tasks__1')}
