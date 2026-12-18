import base64
import os
import tempfile
from pathlib import Path
from uuid import uuid4
import pgserver
import pytest
from fastapi.testclient import TestClient
from app.api import create_app
from app.config import Settings
from app.migrate import migrate

@pytest.fixture(scope='session')
def database():
    # Real PostgreSQL, not SQLite: row locks and unique races are part of the assertion.
    if os.getenv('TEST_DATABASE_URL'):
        url=os.environ['TEST_DATABASE_URL'];migrate(url)
        yield url
        return
    server=pgserver.get_server(Path(tempfile.mkdtemp(prefix='ottovo-tests-'))/'data',cleanup_mode='delete')
    url=server.get_uri();migrate(url)
    yield url
    server.cleanup()

@pytest.fixture
def env(database,tmp_path):
    settings=Settings(database,'t'*64,base64.urlsafe_b64encode(os.urandom(32)).decode(),environment='test',media_root=tmp_path/'media',dev_auth=True)
    app=create_app(settings);s=app.state.service
    with s.repo.connect() as c:
        # Isolate each test with truncation; no test runner parallel flag is used.
        c.execute('TRUNCATE users,series,ips,products CASCADE')
        c.execute('UPDATE feature_flags SET enabled=false')
        users=[uuid4(),uuid4()]
        for n,u in enumerate(users):
            c.execute('INSERT INTO users(id,phone_digest,phone_encrypted) VALUES(%s,%s,%s)',(u,str(u),s.secrets.encrypt('phone','+861380000000'+str(n))))
        series,ip,product,style=uuid4(),uuid4(),uuid4(),uuid4()
        c.execute("INSERT INTO series VALUES(%s,'test series')",(series,))
        c.execute("INSERT INTO ips VALUES(%s,'test IP')",(ip,))
        c.execute("INSERT INTO products(id,external_code,name,category,status) VALUES(%s,'test-product','test pot','soup','published')",(product,))
        c.execute("INSERT INTO sale_styles(id,product_id,series_id,ip_id,sku_code,color,status) VALUES(%s,%s,%s,%s,'test-sku','sage','published')",(style,product,series,ip))
        tokens=[s.new_session(c,u)['access_token'] for u in users]
    client=TestClient(app)
    return {'app':app,'s':s,'client':client,'users':users,'tokens':tokens,'style':style,'series':series,'ip':ip,'product':product}

def headers(env,user=0,key=None):
    return {'Authorization':'Bearer '+env['tokens'][user],'Idempotency-Key':key or str(uuid4())}

def post(env,path,body,user=0,key=None):
    return env['client'].post(path,json=body,headers=headers(env,user,key))

def verification(env,user=0,card=None):
    s=env['s'];card=card or uuid4();reference='test-reference-'+str(card)
    with s.repo.connect() as c:
        c.execute("UPDATE feature_flags SET enabled=true WHERE name='nfc_activation'")
        c.execute('INSERT INTO nfc_cards(id,reference_digest,sale_style_id) VALUES(%s,%s,%s) ON CONFLICT DO NOTHING',(card,s.secrets.digest('card_reference',reference),env['style']))
    challenge=post(env,'/activation/challenges',{'card_reference':reference},user)
    assert challenge.status_code==200,challenge.text
    ch=challenge.json();proof=s.secrets.digest('dev_card_proof',ch['challenge_id']+':'+ch['nonce'])
    result=post(env,'/activation/verify',{'challenge_id':ch['challenge_id'],'proof':proof},user)
    assert result.status_code==200,result.text
    return card,result.json()['verification_token']

def item(env,count='100',unit='mg'):
    r=post(env,'/pantry/items',{'operation_id':str(uuid4()),'name':'test','quantity':count,'unit':unit})
    assert r.status_code==200,r.text
    return r.json()['item_id']
