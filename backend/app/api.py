import logging
from uuid import UUID,uuid4
from fastapi import FastAPI, Request, Depends, Header, Query
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse,Response
from fastapi.exceptions import RequestValidationError
from psycopg.errors import LockNotAvailable, DeadlockDetected, SerializationFailure, UniqueViolation
from .config import Settings,MAX_UPLOAD_BYTES
from .errors import DomainError,friendly
from .models import DevLogin,Refresh,Sms,Login,Challenge,Verify,Activate,PantryCreate,Adjustment,MealCreate,Usage,Upload,Generate,Note,Version,Empty
from .services import Service
from .storage import make_storage
from .media_service import MediaService
from .queries import Queries

log=logging.getLogger('ottovo')

def create_app(settings=None):
    settings=settings or Settings.from_env()
    s=Service(settings,make_storage(settings));media=MediaService(s);q=Queries(s)
    app=FastAPI(title='OTTOVOCOOKER Development API',version='0.2.0',docs_url='/docs' if settings.environment!='production' else None,
        redoc_url='/redoc' if settings.environment!='production' else None,
        openapi_url='/openapi.json' if settings.environment!='production' else None)
    app.state.service=s

    def error(req,code,status):
        return JSONResponse(status_code=status,headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'},content={'error':{'code':code,**friendly(code)},'request_id':getattr(req.state,'request_id',str(uuid4()))})

    @app.middleware('http')
    async def envelope(req:Request,call_next):
        req.state.request_id=str(uuid4())
        if settings.environment=='production' and req.url.scheme!='https': return error(req,'FORBIDDEN',403)
        if req.method=='POST' and not 8<=len(req.headers.get('Idempotency-Key',''))<=128: return error(req,'VALIDATION_ERROR',422)
        try:
            if req.url.path.startswith('/auth/') or req.url.path.startswith('/dev/auth/'):
                # One atomic bucket shared across workers; do not log IP or request body.
                ip=req.client.host if req.client else 'unknown'
                if not s.auth_rate_allowed(ip): return error(req,'RATE_LIMITED',429)
            result=await call_next(req)
        except (LockNotAvailable,DeadlockDetected,SerializationFailure): return error(req,'VERSION_CONFLICT',409)
        except UniqueViolation: return error(req,'IDEMPOTENCY_CONFLICT',409)
        except Exception as exc:
            # Only type and correlation ID: never tokens, proof, body, private URL or raw decoder stack.
            log.error('request_failed request_id=%s type=%s',req.state.request_id,type(exc).__name__)
            return error(req,'INTERNAL_ERROR',500)
        result.headers['X-Request-ID']=req.state.request_id
        result.headers['Cache-Control']='no-store'
        result.headers['X-Content-Type-Options']='nosniff'
        result.headers['Referrer-Policy']='no-referrer'
        result.headers['X-Frame-Options']='DENY'
        return result

    @app.exception_handler(DomainError)
    async def domain(req,exc):
        log.info('domain_error request_id=%s code=%s',getattr(req.state,'request_id','unknown'),exc.code)
        return error(req,exc.code,exc.status)
    @app.exception_handler(RequestValidationError)
    async def invalid(req,exc): return error(req,'VALIDATION_ERROR',422)

    def auth(authorization:str=Header(default='')):
        if not authorization.startswith('Bearer '): raise DomainError('AUTH_REQUIRED',401)
        return s.authenticate(authorization[7:])

    def write(user,scope,key,body,action):
        status,result=s.run(user['id'],scope,key,body,action)
        return JSONResponse(status_code=status,content=jsonable_encoder(result))

    def public(scope,key,body,action):
        status,result=s.run_public(scope,key,body,action)
        return JSONResponse(status_code=status,content=jsonable_encoder(result))

    @app.get('/health')
    def health():
        return s.health()

    @app.get('/config')
    def config(): return q.flags()

    @app.post('/dev/auth/login')
    def dev_login(body:DevLogin,key:str=Header(alias='Idempotency-Key')):
        return public('dev_login',key,body.model_dump(mode='json'),lambda c:s.dev_login(c,body.user_id))

    @app.post('/auth/sms')
    def sms(body:Sms,key:str=Header(alias='Idempotency-Key')):
        # No test SMS code or guessed provider contract is exposed. Vendor adapter blocks M1.
        raise DomainError('PROVIDER_UNAVAILABLE',503)

    @app.post('/auth/login')
    def login(body:Login,key:str=Header(alias='Idempotency-Key')): raise DomainError('PROVIDER_UNAVAILABLE',503)

    @app.post('/auth/refresh')
    def refresh(body:Refresh,key:str=Header(alias='Idempotency-Key')):
        return public('refresh',key,body.model_dump(),lambda c:s.refresh(c,body.refresh_token))

    @app.post('/auth/logout')
    def logout(body:Empty,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        return write(user,'logout',key,{},lambda c:s.logout(c,user['session_id'],user['id']))

    @app.get('/catalog/products')
    def catalog(): return q.catalog()

    @app.get('/styles/{style_id}/ar-manifest')
    def manifest(style_id:UUID,platform:str=Query(pattern='^(android|ios)$')): return q.manifest(style_id,platform)

    @app.post('/activation/challenges')
    def challenges(body:Challenge,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        data=body.model_dump(mode='json');return write(user,'nfc_challenge',key,data,lambda c:s.nfc_challenge(c,user['id'],data))

    @app.post('/activation/verify')
    def verify(body:Verify,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        data=body.model_dump(mode='json');return write(user,'nfc_verify',key,data,lambda c:s.nfc_verify(c,user['id'],data))

    @app.post('/activations')
    def activation(body:Activate,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        data=body.model_dump(mode='json');return write(user,'activation',key,data,lambda c:s.activate(c,user['id'],data))

    @app.get('/operations/{operation_id}')
    def operation(operation_id:UUID,user=Depends(auth)): return q.operation(user['id'],operation_id)

    @app.get('/pantry/items')
    def pantry(user=Depends(auth),cursor:UUID|None=None): return q.pantry(user['id'],cursor)

    @app.get('/pantry/items/{item_id}')
    def item(item_id:UUID,user=Depends(auth)): return q.owned(user['id'],'pantry_items',item_id)

    @app.post('/pantry/items')
    def item_create(body:PantryCreate,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        data=body.model_dump(mode='json');return write(user,'pantry_create',key,data,lambda c:s.pantry_create(c,user['id'],data))

    @app.get('/pantry/items/{item_id}/ledger')
    def ledger(item_id:UUID,user=Depends(auth),offset:int=Query(default=0,ge=0,le=100000)): return q.ledger(user['id'],item_id,offset)

    @app.post('/pantry/transactions')
    def adjust(body:Adjustment,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        data=body.model_dump(mode='json');return write(user,'pantry_adjust',key,data,lambda c:s.pantry_adjust(c,user['id'],data))

    @app.post('/meals')
    def meal(body:MealCreate,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        data=body.model_dump(mode='json');return write(user,'meal_create',key,data,lambda c:s.meal_create(c,user['id'],data))

    @app.get('/meals/{meal_id}')
    def meal_get(meal_id:UUID,user=Depends(auth)): return q.owned(user['id'],'meals',meal_id)

    @app.post('/meals/{meal_id}/usage-confirmations')
    def usage(meal_id:UUID,body:Usage,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        data=body.model_dump(mode='json');return write(user,'meal_usage:'+str(meal_id),key,data,lambda c:s.meal_usage(c,user['id'],meal_id,data))

    @app.post('/meals/{meal_id}/finish')
    def finish(meal_id:UUID,body:Empty,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        return write(user,'meal_finish:'+str(meal_id),key,{},lambda c:s.meal_finish(c,user['id'],meal_id))

    @app.post('/media/uploads')
    def upload(body:Upload,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        data=body.model_dump(mode='json');return write(user,'media_upload',key,data,lambda c:media.create(c,user['id'],data))

    @app.post('/media/{media_id}/complete')
    def complete(media_id:UUID,body:Empty,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        return write(user,'media_complete:'+str(media_id),key,{},lambda c:media.complete(c,user['id'],media_id))

    @app.post('/media/{media_id}/upload-ticket')
    def ticket(media_id:UUID,body:Empty,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        return write(user,'media_ticket:'+str(media_id),key,{},lambda c:media.refresh_ticket(c,user['id'],media_id))

    @app.get('/media/{media_id}')
    def media_get(media_id:UUID,user=Depends(auth)): return q.owned(user['id'],'media',media_id)

    @app.post('/media/{media_id}/download-url')
    def download(media_id:UUID,body:Empty,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        return write(user,'media_download:'+str(media_id),key,{},lambda c:media.download(c,user['id'],media_id))

    @app.put('/dev/uploads/{media_id}')
    async def put(media_id:UUID,request:Request,expires:int,ticket:str,user=Depends(auth)):
        data=bytearray()
        async for chunk in request.stream():
            data.extend(chunk)
            if len(data)>MAX_UPLOAD_BYTES: raise DomainError('MEDIA_REJECTED',413)
        return s.transaction(lambda c:media.local_put(c,user['id'],media_id,expires,ticket,bytes(data)))

    @app.get('/dev/downloads/{media_id}')
    def local_download(media_id:UUID,expires:int,signature:str):
        data=s.transaction(lambda c:media.local_download(c,media_id,expires,signature))
        return Response(content=data,media_type='application/octet-stream',headers={'Content-Disposition':'attachment; filename="private-image"'})

    @app.post('/generation-tasks')
    def generation(body:Generate,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        data=body.model_dump(mode='json');return write(user,'task_submit',key,data,lambda c:media.submit(c,user['id'],data))

    @app.get('/generation-tasks/{task_id}')
    def task(task_id:UUID,user=Depends(auth)): return q.owned(user['id'],'generation_tasks',task_id)

    @app.get('/memories/{memory_id}')
    def memory(memory_id:UUID,user=Depends(auth)): return q.owned(user['id'],'memories',memory_id)

    @app.post('/memories/{memory_id}/delete')
    def delete(memory_id:UUID,body:Version,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        return write(user,'memory_delete:'+str(memory_id),key,body.model_dump(),lambda c:s.memory_delete(c,user['id'],memory_id,body.expected_version))

    @app.get('/me/stories')
    def stories(user=Depends(auth)): return q.stories(user['id'])

    @app.get('/me/stories/{instance_id}')
    def story(instance_id:UUID,user=Depends(auth)): return q.story(user['id'],instance_id)

    @app.post('/notes')
    def note(body:Note,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        data=body.model_dump(mode='json');return write(user,'note_send',key,data,lambda c:s.note_send(c,user['id'],data))

    @app.get('/notes')
    def notes(user=Depends(auth)): return q.notes(user['id'])

    @app.post('/notes/{note_id}/read')
    def read_note(note_id:UUID,body:Empty,user=Depends(auth),key:str=Header(alias='Idempotency-Key')):
        return write(user,'note_read:'+str(note_id),key,{},lambda c:s.note_read(c,user['id'],note_id))

    @app.get('/visits')
    def visits(user=Depends(auth)):
        return q.pending_feature('visit_matching')

    from .admin import register_admin
    register_admin(app,s,auth,write)
    from .scenes import register_scenes
    register_scenes(app,s,auth,write)
    return app
