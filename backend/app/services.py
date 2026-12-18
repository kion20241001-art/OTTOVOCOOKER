"""Business rules. Each write method is called inside run()/run_public()'s transaction."""
import json
import secrets
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from uuid import uuid4
from zoneinfo import ZoneInfo
from psycopg.types.json import Jsonb
from .config import ACCESS_TTL_SECONDS, REFRESH_TTL_SECONDS, VERIFICATION_TTL_SECONDS, LIFE_SLOT_HOURS,MAX_QUANTITY_UNITS,STORY_CHAPTER_HOURS,QUIET_HOURS_END
from .errors import DomainError, friendly
from .repository import Repository
from .security import Secrets, canonical, payload_hash

def now_utc():
    return datetime.now(timezone.utc)

def quantity(text, signed=False):
    if not isinstance(text, str) or len(text)>32:
        raise DomainError('VALIDATION_ERROR', 422)
    try:
        value = Decimal(text)
        if not value.is_finite() or value!=value.to_integral_value() or abs(value)>MAX_QUANTITY_UNITS or (value<0 and not signed):
            raise InvalidOperation
        return int(value)
    except (InvalidOperation, ValueError):
        raise DomainError('VALIDATION_ERROR', 422)

def next_reply_slot(instant, tz):
    local = instant.astimezone(ZoneInfo(tz))
    for hour in LIFE_SLOT_HOURS:
        target = local.replace(hour=hour, minute=0, second=0, microsecond=0)
        if hour>=QUIET_HOURS_END and target>local:
            return target.astimezone(timezone.utc)
    return (local+timedelta(days=1)).replace(hour=QUIET_HOURS_END, minute=0, second=0, microsecond=0).astimezone(timezone.utc)

class Service:
    def __init__(self, settings, storage=None):
        self.settings = settings
        self.repo = Repository(settings.database_url)
        self.secrets = Secrets(settings)
        self.storage = storage

    def transaction(self,action):
        with self.repo.connect() as c: return action(c)

    def health(self):
        with self.repo.connect() as c: self.repo.one(c,'services__health__1')
        return {'status':'ok','build':'0.1.0','production_ready':False}

    def auth_rate_allowed(self,ip):
        bucket=self.secrets.digest('auth_rate',ip)
        with self.repo.connect() as c:
            row=self.repo.one(c,'services__auth_rate_allowed__1',(bucket,))
        return row['hits']<=20

    def run(self, owner, scope, key, body, action):
        # TRANSACTION: request deduplication and all business writes commit together.
        if not key or not 8<=len(key)<=128:
            raise DomainError('VALIDATION_ERROR', 422)
        digest = payload_hash(body)
        with self.repo.connect() as c:
            self.repo.execute(c,'services__run__1')
            self.repo.execute(c,'services__run__2', (owner,scope,key,digest))
            record = self.repo.one(c, 'services__run__3', (owner,scope,key))
            if record['payload_hash']!=digest:
                raise DomainError('IDEMPOTENCY_CONFLICT')
            if record['response_encrypted'] is not None:
                return record['http_status'], json.loads(self.secrets.decrypt('operation_response',record['response_encrypted']))
            result = action(c)
            status = 200
            self.repo.execute(c,'services__run__4', (status,self.secrets.encrypt('operation_response',canonical(result)),owner,scope,key))
            return status,result

    def run_public(self, scope, key, body, action):
        # Auth operation results contain secrets: store encrypted responses, never raw tokens.
        if not key or not 8<=len(key)<=128:
            raise DomainError('VALIDATION_ERROR', 422)
        kd = self.secrets.digest('public_operation',scope+':'+key)
        ph = payload_hash(body)
        with self.repo.connect() as c:
            self.repo.execute(c,'services__run_public__1', (int(kd[:15],16),))
            old = self.repo.one(c, 'services__run_public__2', (scope,kd))
            if old:
                if old['payload_hash']!=ph:
                    raise DomainError('IDEMPOTENCY_CONFLICT')
                return old['http_status'], json.loads(self.secrets.decrypt('auth_response',old['response_encrypted']))
            status,result = action(c)
            self.repo.execute(c,'services__run_public__3',
                      (scope,kd,ph,self.secrets.encrypt('auth_response',canonical(result)),status))
            return status,result

    def new_session(self, c, owner, family=None):
        access,refresh = secrets.token_urlsafe(32),secrets.token_urlsafe(48)
        current=now_utc()
        self.repo.execute(c,'services__new_session__1',
                  (uuid4(),owner,family or uuid4(),self.secrets.digest('access',access),self.secrets.digest('refresh',refresh),current+timedelta(seconds=ACCESS_TTL_SECONDS),current+timedelta(seconds=REFRESH_TTL_SECONDS)))
        return {'access_token':access,'refresh_token':refresh,'expires_in':ACCESS_TTL_SECONDS,'token_type':'Bearer'}

    def dev_login(self, c, user_id):
        if self.settings.environment not in ('test','development') or not self.settings.dev_auth:
            raise DomainError('NOT_FOUND',404)
        if not self.repo.one(c,'services__dev_login__1',(user_id,)):
            raise DomainError('AUTH_REQUIRED',401)
        return 200,self.new_session(c,user_id)

    def refresh(self,c,token):
        digest=self.secrets.digest('refresh',token)
        row=self.repo.one(c,'services__refresh__1',(digest,))
        if row and row['revoked_at'] is None and row['refresh_expires_at']>now_utc():
            self.repo.execute(c,'services__refresh__3',(digest,row['family_id']))
            self.repo.execute(c,'services__refresh__4',(row['id'],))
            return 200,self.new_session(c,row['owner_user_id'],row['family_id'])
        consumed=self.repo.one(c,'services__refresh__2',(digest,))
        if consumed:
            # Return, rather than raise inside transaction: security revocation MUST commit.
            self.repo.execute(c,'services__refresh__5',(consumed['family_id'],))
        return 401,{'error':{'code':'AUTH_REQUIRED',**friendly('AUTH_REQUIRED')}}

    def authenticate(self,token):
        with self.repo.connect() as c:
            row=self.repo.one(c,'services__authenticate__1',
                              (self.secrets.digest('access',token),))
            if not row:
                raise DomainError('AUTH_REQUIRED',401)
            return row

    def logout(self,c,session_id,owner):
        self.repo.execute(c,'services__logout__1',(session_id,owner))
        return {'logged_out':True}

    def nfc_challenge(self,c,owner,body):
        self.repo.feature(c,'nfc_activation')
        # Only a development proof adapter exists until chip/KMS protocol is supplied.
        if self.settings.environment=='production' or not self.settings.dev_auth:
            raise DomainError('PROVIDER_UNAVAILABLE',503)
        card=self.repo.one(c,'services__nfc_challenge__1',(self.secrets.digest('card_reference',body['card_reference']),))
        if not card:
            raise DomainError('CARD_INVALID')
        challenge,nonce=uuid4(),secrets.token_urlsafe(32)
        expiry=now_utc()+timedelta(seconds=VERIFICATION_TTL_SECONDS)
        self.repo.execute(c,'services__nfc_challenge__2',(challenge,owner,card['id'],nonce,expiry))
        return {'challenge_id':str(challenge),'nonce':nonce,'expires_at':expiry.isoformat(),'adapter':'development_only'}

    def nfc_verify(self,c,owner,body):
        self.repo.feature(c,'nfc_activation')
        if self.settings.environment=='production' or not self.settings.dev_auth:
            raise DomainError('PROVIDER_UNAVAILABLE',503)
        challenge=self.repo.one(c,'services__nfc_verify__1',(body['challenge_id'],owner))
        if not challenge or challenge['used_at'] or challenge['expires_at']<=now_utc():
            raise DomainError('VERIFICATION_EXPIRED')
        expected=self.secrets.digest('dev_card_proof',str(challenge['id'])+':'+challenge['nonce'])
        if not secrets.compare_digest(expected,body['proof']):
            raise DomainError('CARD_INVALID')
        card=self.repo.one(c,'services__nfc_verify__2',(challenge['card_id'],))
        if not card or card['status']!='issued': raise DomainError('CARD_INVALID')
        if card['owner_user_id'] and card['owner_user_id']!=owner: raise DomainError('CARD_BOUND_OTHER')
        if self.repo.one(c,'services__nfc_verify__3',(owner,card['sale_style_id'])):
            raise DomainError('STYLE_ALREADY_OWNED')
        token=secrets.token_urlsafe(32)
        self.repo.execute(c,'services__nfc_verify__4',
                  (self.secrets.digest('verification',token),owner,challenge['card_id'],challenge['id'],challenge['expires_at']))
        self.repo.execute(c,'services__nfc_verify__5',(challenge['id'],))
        return {'verification_token':token,'expires_at':challenge['expires_at'].isoformat()}

    def activate(self,c,owner,body):
        self.repo.feature(c,'nfc_activation')
        if self.settings.environment=='production':
            raise DomainError('PROVIDER_UNAVAILABLE',503)
        # TRANSACTION lock order: account -> verification -> card. Account serializes same-style races.
        self.repo.execute(c,'services__activate__1',(owner,))
        previous=self.repo.one(c,'services__activate__2',(owner,body['operation_id']))
        if previous:
            if previous['payload_hash']!=payload_hash(body):
                raise DomainError('IDEMPOTENCY_CONFLICT')
            return previous['result']
        verified=self.repo.one(c,'services__activate__3',(self.secrets.digest('verification',body['verification_token']),owner))
        if not verified or verified['consumed_at'] or verified['expires_at']<=now_utc():
            raise DomainError('VERIFICATION_EXPIRED')
        card=self.repo.one(c,'services__activate__4',(verified['card_id'],))
        if not card or card['status']!='issued':
            raise DomainError('CARD_INVALID')
        # Ownership MUST win over STYLE_ALREADY_OWNED, including concurrent requests.
        if card['owner_user_id'] and card['owner_user_id']!=owner:
            raise DomainError('CARD_BOUND_OTHER')
        style=self.repo.one(c,'services__activate__5',(card['sale_style_id'],))
        if self.repo.one(c,'services__activate__6',(owner,style['series_id'],style['ip_id'],style['id'])):
            raise DomainError('STYLE_ALREADY_OWNED')
        character=self.repo.one(c,'services__activate__7',(owner,style['ip_id']))
        first=character is None
        character_id=uuid4() if first else character['id']
        if first:
            self.repo.execute(c,'services__activate__14',(character_id,owner,style['ip_id']))
        self.repo.execute(c,'services__activate__8',(owner,card['id']))
        activation_id=uuid4()
        result={'activation_id':str(activation_id),'character_id':str(character_id),'next_page':'P04' if first else 'P06','sale_style_id':str(style['id'])}
        self.repo.execute(c,'services__activate__9',
                  (activation_id,owner,card['id'],style['id'],style['series_id'],style['ip_id'],character_id,body['operation_id'],payload_hash(body),Jsonb(result)))
        self.repo.execute(c,'services__activate__10',(uuid4(),activation_id,owner,style['id']))
        self.repo.execute(c,'services__activate__11',(uuid4(),owner,activation_id))
        self.repo.execute(c,'services__activate__12',(uuid4(),activation_id,owner))
        self.repo.execute(c,'services__activate__13',(verified['token_digest'],))
        return result

    def replay_operation(self,c,table,owner,body):
        # table is a source-code literal selected by each service method, never request input.
        row=self.repo.operation_record(c,table,owner,body['operation_id'])
        if row and row['payload_hash']!=payload_hash(body):
            raise DomainError('IDEMPOTENCY_CONFLICT')
        return row

    def pantry_create(self,c,owner,body):
        self.repo.execute(c,'services__pantry_create__1',(owner,))
        old=self.replay_operation(c,'pantry_items',owner,body)
        if old:
            return {'item_id':str(old['id'])}
        item=uuid4(); count=quantity(body['quantity'])
        self.repo.execute(c,'services__pantry_create__2',(item,owner,body['name'],body['unit'],body['operation_id'],payload_hash(body)))
        if count:
            self.apply_delta(c,owner,item,count,'inbound',body['operation_id'],body['unit'],None,None,'initial stock')
        return {'item_id':str(item)}

    def apply_delta(self,c,owner,item,delta,kind,operation,unit,meal=None,usage_version=None,reason=''):
        row=self.repo.owned(c,'pantry_items',item,owner,True)
        if row['unit']!=unit:
            raise DomainError('VALIDATION_ERROR',422)
        if row['balance_units']+delta<0:
            raise DomainError('STOCK_INSUFFICIENT')
        if row['balance_units']+delta>MAX_QUANTITY_UNITS:
            raise DomainError('VALIDATION_ERROR',422)
        if delta:
            self.repo.execute(c,'services__apply_delta__1',
                      (uuid4(),owner,item,unit,delta,kind,operation,meal,usage_version,reason))
            self.repo.execute(c,'services__apply_delta__2',(delta,item))

    def pantry_adjust(self,c,owner,body):
        row=self.repo.owned(c,'pantry_items',body['item_id'],owner,True)
        old=self.repo.one(c,'services__pantry_adjust__1',(owner,body['operation_id']))
        count=quantity(body['quantity'],signed=body['ledger_type']=='correction')
        delta=-count if body['ledger_type'] in ('usage','loss') else count
        if not delta or row['unit']!=body['unit']:
            raise DomainError('VALIDATION_ERROR',422)
        if old:
            if old['payload_hash']!=payload_hash(body):
                raise DomainError('IDEMPOTENCY_CONFLICT')
            return old['response']
        if row['version']!=body['expected_version']:
            raise DomainError('VERSION_CONFLICT')
        self.apply_delta(c,owner,body['item_id'],delta,body['ledger_type'],body['operation_id'],body['unit'],reason=body['reason'])
        result={'operation_id':str(body['operation_id'])}
        self.repo.execute(c,'services__pantry_adjust__2',(owner,body['operation_id'],payload_hash(body),Jsonb(result)))
        return result

    def meal_create(self,c,owner,body):
        self.repo.execute(c,'services__meal_create__1',(owner,))
        old=self.replay_operation(c,'meals',owner,body)
        if old:
            return {'meal_id':str(old['id']),'memory_id':str(self.repo.one(c,'services__meal_create__5',(old['id'],))['id'])}
        if body.get('media_id'):
            media=self.repo.owned(c,'media',body['media_id'],owner)
            if media['status']!='accepted' or media['purpose']!='meal':
                raise DomainError('MEDIA_NOT_READY')
        account=self.repo.one(c,'services__meal_create__2',(owner,))
        meal,memory=uuid4(),uuid4()
        self.repo.execute(c,'services__meal_create__3',
                  (meal,owner,body['operation_id'],payload_hash(body),body.get('media_id'),body['eaten_at'],account['business_timezone']))
        self.repo.execute(c,'services__meal_create__4',(memory,owner,meal,body.get('media_id')))
        # Expected quantities are a draft only. No stock mutation here.
        return {'meal_id':str(meal),'memory_id':str(memory)}

    def meal_usage(self,c,owner,meal_id,body):
        meal=self.repo.owned(c,'meals',meal_id,owner,True)
        # Permanent operation replay for this mutable aggregate, even after idempotency retention.
        ph=payload_hash(body)
        prior=self.repo.one(c,'services__meal_usage__1',(owner,body['operation_id']))
        if prior:
            if prior['payload_hash']!=payload_hash({'meal_id':str(meal_id),'body':body}):
                raise DomainError('IDEMPOTENCY_CONFLICT')
            return prior['response']
        if meal['usage_version']!=body['expected_usage_version']:
            raise DomainError('VERSION_CONFLICT')
        old={str(r['pantry_item_id']):r['quantity_units'] for r in self.repo.all(c,'services__meal_usage__5',(meal_id,))}
        proposed={str(r['item_id']):r for r in body['quantities']}
        if len(proposed)!=len(body['quantities']):
            raise DomainError('VALIDATION_ERROR',422)
        version=meal['usage_version']+1
        # TRANSACTION: stable row lock order makes multi-item corrections all-or-nothing.
        for item_id in sorted(old.keys()|proposed.keys()):
            row=self.repo.owned(c,'pantry_items',item_id,owner,True)
            new=quantity(proposed[item_id]['quantity']) if item_id in proposed else 0
            if item_id in proposed and (row['unit']!=proposed[item_id]['unit'] or row['version']!=proposed[item_id]['expected_version']):
                raise DomainError('VERSION_CONFLICT')
            delta=old.get(item_id,0)-new
            self.apply_delta(c,owner,item_id,delta,'usage' if delta<0 else 'correction',body['operation_id'],row['unit'],meal_id,version,'meal usage confirmation/correction')
            self.repo.execute(c,'services__meal_usage__4',(meal_id,item_id,owner,new))
        self.repo.execute(c,'services__meal_usage__2',(version,meal_id))
        result={'meal_id':str(meal_id),'usage_version':version}
        self.repo.execute(c,'services__meal_usage__3',(owner,body['operation_id'],meal_id,payload_hash({'meal_id':str(meal_id),'body':body}),Jsonb(result)))
        return result

    def meal_finish(self,c,owner,meal_id):
        meal=self.repo.owned(c,'meals',meal_id,owner,True)
        result=meal['finished_result'] or secrets.choice(['满足','困困','晕碳'])
        self.repo.execute(c,'services__meal_finish__1',(result,meal_id))
        # Rewards deliberately separate and disabled until approved reward table exists.
        return {'meal_id':str(meal_id),'result':result}

    def note_send(self,c,owner,body):
        self.repo.execute(c,'services__note_send__1',(owner,))
        old=self.replay_operation(c,'notes',owner,body)
        if old:
            return {'note_id':str(old['id'])}
        self.repo.owned(c,'characters',body['character_id'],owner)
        tz=self.repo.one(c,'services__note_send__4',(owner,))['business_timezone']
        note=uuid4(); due=next_reply_slot(now_utc(),tz)
        self.repo.execute(c,'services__note_send__2',(note,owner,body['character_id'],body['body'],body['operation_id'],payload_hash(body)))
        self.repo.execute(c,'services__note_send__3',(note,due))
        return {'note_id':str(note),'reply_not_before':due.isoformat()}

    def story(self,c,owner,instance_id):
        row=self.repo.owned(c,'story_instances',instance_id,owner)
        elapsed=(now_utc()-row['starts_at']).total_seconds()
        return {'instance_id':str(row['id']),'starts_at':row['starts_at'].isoformat(),'server_time':now_utc().isoformat(),
                'chapters':[{'hour':hour,'unlocked':elapsed>=hour*3600} for hour in STORY_CHAPTER_HOURS],'rules_version':row['rules_version']}

    def memory_delete(self,c,owner,memory_id,version):
        row=self.repo.owned(c,'memories',memory_id,owner,True)
        if row['deleted_at']: return {'deleted':True}
        if row['version']!=version: raise DomainError('VERSION_CONFLICT')
        self.repo.execute(c,'memory_delete_update',(memory_id,))
        return {'deleted':True}

    def note_read(self,c,owner,note_id):
        self.repo.owned(c,'notes',note_id,owner,True)
        self.repo.execute(c,'note_read_update',(note_id,))
        return {'read':True}
