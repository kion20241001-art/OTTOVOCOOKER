from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timezone,timedelta
from threading import Barrier
from uuid import uuid4
import pytest
from .conftest import post,headers,verification,item

pytestmark=pytest.mark.postgres

def race(actions):
    barrier=Barrier(len(actions))
    def run(action): barrier.wait(timeout=5);return action()
    with ThreadPoolExecutor(max_workers=len(actions)) as pool: return list(pool.map(run,actions))

def test_U03_two_accounts_same_card(env):
    card,token0=verification(env,0);_,token1=verification(env,1,card)
    responses=race([lambda:post(env,'/activations',{'verification_token':token0,'operation_id':str(uuid4())},0),lambda:post(env,'/activations',{'verification_token':token1,'operation_id':str(uuid4())},1)])
    assert sorted(r.status_code for r in responses)==[200,409]
    assert [r.json()['error']['code'] for r in responses if r.status_code==409]==['CARD_BOUND_OTHER']
    with env['s'].repo.connect() as c:
        for table in ('activations','characters','pots','entitlement_grants','story_instances'):
            assert c.execute('SELECT count(*) FROM '+table).fetchone()['count']==1
        assert c.execute('SELECT owner_user_id FROM nfc_cards WHERE id=%s',(card,)).fetchone()['owner_user_id'] is not None

def test_U04_same_account_two_cards_same_style(env):
    card0,token0=verification(env);card1,token1=verification(env)
    responses=race([lambda:post(env,'/activations',{'verification_token':token0,'operation_id':str(uuid4())}),lambda:post(env,'/activations',{'verification_token':token1,'operation_id':str(uuid4())})])
    assert sorted(r.status_code for r in responses)==[200,409]
    assert [r.json()['error']['code'] for r in responses if r.status_code==409]==['STYLE_ALREADY_OWNED']
    with env['s'].repo.connect() as c:
        assert c.execute('SELECT count(*) FROM nfc_cards WHERE owner_user_id IS NOT NULL').fetchone()['count']==1
        assert c.execute('SELECT count(*) FROM activation_verifications WHERE consumed_at IS NOT NULL').fetchone()['count']==1
        assert c.execute('SELECT count(*) FROM entitlement_grants').fetchone()['count']==1

def test_U08_concurrent_stock_and_recovery(env):
    ident=item(env,'10');data={'item_id':ident,'quantity':'7','unit':'mg','ledger_type':'usage','expected_version':1,'reason':'cook'}
    results=race([lambda:post(env,'/pantry/transactions',{**data,'operation_id':str(uuid4())}),lambda:post(env,'/pantry/transactions',{**data,'operation_id':str(uuid4())})])
    assert sorted(r.status_code for r in results)==[200,409]
    row=env['client'].get('/pantry/items/'+ident,headers=headers(env)).json()
    assert row['balance_units']=='3' and row['version']==2
    insufficient=post(env,'/pantry/transactions',{**data,'expected_version':2,'operation_id':str(uuid4())})
    assert insufficient.status_code==409 and insufficient.json()['error']['code']=='STOCK_INSUFFICIENT'
    assert post(env,'/pantry/transactions',{**data,'quantity':'3','expected_version':2,'operation_id':str(uuid4())}).status_code==200
    with env['s'].repo.connect() as c:
        assert c.execute('SELECT balance_units FROM pantry_items WHERE id=%s',(ident,)).fetchone()['balance_units']==0
        assert c.execute('SELECT sum(delta_units) AS balance FROM stock_ledger WHERE pantry_item_id=%s',(ident,)).fetchone()['balance']==0

def test_U10_memory_then_usage_then_correction(env):
    ident=item(env)
    meal=post(env,'/meals',{'operation_id':str(uuid4()),'eaten_at':datetime.now(timezone.utc).isoformat(),'expected_quantities':[{'quantity':'30','unit':'mg'}]}).json()
    with env['s'].repo.connect() as c:
        assert c.execute('SELECT balance_units FROM pantry_items WHERE id=%s',(ident,)).fetchone()['balance_units']==100
    body={'operation_id':str(uuid4()),'expected_usage_version':0,'quantities':[{'item_id':ident,'quantity':'30','unit':'mg','expected_version':1}]}
    key=str(uuid4());path='/meals/'+meal['meal_id']+'/usage-confirmations'
    first=post(env,path,body,key=key);repeat=post(env,path,body,key=key)
    assert first.status_code==200 and first.json()==repeat.json()
    correction={'operation_id':str(uuid4()),'expected_usage_version':1,'quantities':[{'item_id':ident,'quantity':'10','unit':'mg','expected_version':2}]}
    assert post(env,path,correction).status_code==200
    assert post(env,'/memories/'+meal['memory_id']+'/delete',{'expected_version':0}).status_code==200
    with env['s'].repo.connect() as c:
        assert c.execute('SELECT balance_units FROM pantry_items WHERE id=%s',(ident,)).fetchone()['balance_units']==90
        rows=c.execute('SELECT delta_units,ledger_type FROM stock_ledger WHERE pantry_item_id=%s ORDER BY created_at,id',(ident,)).fetchall()
        assert [(r['delta_units'],r['ledger_type']) for r in rows]==[(100,'inbound'),(-30,'usage'),(20,'correction')]

def test_idempotency_payload_and_permanent_operation(env):
    body={'operation_id':str(uuid4()),'name':'rice','quantity':'2','unit':'count'};key=str(uuid4())
    a=post(env,'/pantry/items',body,key=key)
    assert post(env,'/pantry/items',{**body,'quantity':'3'},key=key).status_code==409
    with env['s'].repo.connect() as c: c.execute('DELETE FROM idempotency_records')
    assert post(env,'/pantry/items',body).json()==a.json()
    assert post(env,'/pantry/items',{**body,'quantity':'3'}).status_code==409

def test_card_owner_conflict_precedes_style(env):
    card0,token0=verification(env,0);_,token1=verification(env,1,card0)
    assert post(env,'/activations',{'verification_token':token0,'operation_id':str(uuid4())}).status_code==200
    _,token2=verification(env,1)
    assert post(env,'/activations',{'verification_token':token2,'operation_id':str(uuid4())},1).status_code==200
    r=post(env,'/activations',{'verification_token':token1,'operation_id':str(uuid4())},1)
    assert r.status_code==409 and r.json()['error']['code']=='CARD_BOUND_OTHER'

def test_U14_story_server_time_and_pending_rewards(env):
    _,token=verification(env)
    assert post(env,'/activations',{'verification_token':token,'operation_id':str(uuid4())}).status_code==200
    stories=env['client'].get('/me/stories',headers=headers(env)).json()['items'];story=stories[0]['id']
    before=env['client'].get('/me/stories/'+story,headers={**headers(env),'X-Client-Time':'2099-01-01T00:00:00Z','X-Timezone':'UTC'}).json()
    assert [r['unlocked'] for r in before['chapters']]==[True,False,False,False]
    with env['s'].repo.connect() as c: c.execute("UPDATE story_instances SET starts_at=starts_at-interval '73 hours' WHERE id=%s",(story,))
    after=env['client'].get('/me/stories/'+story,headers=headers(env)).json()
    assert all(r['unlocked'] for r in after['chapters'])
    assert env['client'].get('/config').json()['features']['daily_meal_stamp'] is False

def test_auth_refresh_rotation_and_replay_revocation(env):
    s=env['s']
    with s.repo.connect() as c: tokens=s.new_session(c,env['users'][0])
    first=post(env,'/auth/refresh',{'refresh_token':tokens['refresh_token']})
    assert first.status_code==200
    replay=post(env,'/auth/refresh',{'refresh_token':tokens['refresh_token']})
    assert replay.status_code==401
    assert env['client'].get('/pantry/items',headers={'Authorization':'Bearer '+first.json()['access_token']}).status_code==401
