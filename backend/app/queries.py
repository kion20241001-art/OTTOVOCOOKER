from uuid import UUID
from .errors import DomainError

class Queries:
    """Read query repository and read-model shaping; contains no write business rules."""
    def __init__(self,s): self.s=s;self.repo=s.repo

    def owned(self,owner,table,entity_id):
        with self.repo.connect() as c:
            row=self.repo.owned(c,table,entity_id,owner)
            allowed={
                'media':('id','purpose','status','validation_report'),
                'generation_tasks':('id','media_id','status','cancellable','attempts','error_code','updated_at'),
                'memories':('id','meal_id','media_id','task_id','deleted_at','version'),
                'meals':('id','media_id','eaten_at','business_timezone','usage_version','finished_result'),
                'pantry_items':('id','name','unit','balance_units','version','created_at')
            }[table]
            return {k:str(row[k]) if k=='balance_units' else row[k] for k in allowed}

    def pantry(self,owner,cursor=None):
        with self.repo.connect() as c:
            rows=self.repo.all(c,'SELECT id,name,unit,balance_units::text AS quantity,version,created_at FROM pantry_items WHERE owner_user_id=%s AND (%s::uuid IS NULL OR id>%s::uuid) ORDER BY id LIMIT 51',(owner,cursor,cursor))
            return {'items':rows[:50],'next_cursor':str(rows[49]['id']) if len(rows)>50 else None}

    def ledger(self,owner,item,cursor=0):
        with self.repo.connect() as c:
            self.repo.owned(c,'pantry_items',item,owner)
            rows=self.repo.all(c,'SELECT id,unit,delta_units::text AS quantity,ledger_type,operation_id,created_at FROM stock_ledger WHERE owner_user_id=%s AND pantry_item_id=%s ORDER BY created_at,id LIMIT 100 OFFSET %s',(owner,item,cursor))
            return {'items':rows,'next_offset':cursor+100 if len(rows)==100 else None}

    def story(self,owner,instance):
        with self.repo.connect() as c: return self.s.story(c,owner,instance)

    def stories(self,owner):
        with self.repo.connect() as c:
            return {'items':self.repo.all(c,'SELECT id,activation_id,starts_at,rules_version FROM story_instances WHERE owner_user_id=%s ORDER BY starts_at,id LIMIT 100',(owner,))}

    def operation(self,owner,operation_id):
        with self.repo.connect() as c:
            row=self.repo.one(c,'SELECT result FROM activations WHERE owner_user_id=%s AND operation_id=%s',(owner,operation_id))
            if not row: raise DomainError('NOT_FOUND',404)
            return row['result']

    def flags(self):
        with self.repo.connect() as c: return {'features':{r['name']:r['enabled'] for r in self.repo.all(c,'SELECT name,enabled FROM feature_flags ORDER BY name')}}

    def pending_feature(self,name):
        with self.repo.connect() as c: self.repo.feature(c,name)
        raise DomainError('PROVIDER_UNAVAILABLE',503)

    def notes(self,owner):
        with self.repo.connect() as c:
            return {'items':self.repo.all(c,'SELECT n.id,n.body,n.sent_at,n.read_at,r.body AS reply FROM notes n LEFT JOIN replies r ON r.note_id=n.id WHERE n.owner_user_id=%s ORDER BY n.sent_at DESC,n.id LIMIT 50',(owner,))}

    def manifest(self,style,platform):
        with self.repo.connect() as c:
            self.repo.feature(c,'ar_device_release')
            row=self.repo.one(c,"SELECT r.manifest,r.id,r.android_asset_id,r.ios_asset_id FROM sale_styles s JOIN sku_asset_releases r ON r.id=s.published_release_id WHERE s.id=%s AND s.status='published' AND r.status='published'",(style,))
            if not row: raise DomainError('AR_ASSET_UNAVAILABLE',404)
            asset=row['android_asset_id'] if platform=='android' else row['ios_asset_id']
            if not asset: raise DomainError('AR_ASSET_UNAVAILABLE',404)
            a=self.repo.one(c,"SELECT * FROM model_assets WHERE id=%s AND platform=%s AND status='approved'",(asset,platform))
            if not a or (platform=='ios' and a['format']!='usdz'): raise DomainError('AR_ASSET_UNAVAILABLE',404)
            manifest=dict(row['manifest'])
            manifest['asset']={'id':str(a['id']),'sha256':a['sha256'],'format':a['format']}
            if self.s.settings.media_driver=='s3': manifest['asset']['url']=self.s.storage.download_url(a['object_key'])
            else: raise DomainError('AR_ASSET_UNAVAILABLE',404)  # No pretend native AR using a local dummy URL.
            return manifest

    def catalog(self):
        with self.repo.connect() as c:
            return {'items':self.repo.all(c,"SELECT s.id,s.sku_code,s.color,p.name,s.store_url,false AS ar_ready FROM sale_styles s JOIN products p ON p.id=s.product_id WHERE s.status='published' AND p.status='published' ORDER BY s.id LIMIT 100")}

