"""Development-only sample records. No production cards, model assets or published AR."""
from uuid import UUID
from .config import Settings
from .services import Service

def seed():
    settings=Settings.from_env()
    if settings.environment!='development': raise RuntimeError('Development seed refused')
    s=Service(settings)
    with s.repo.connect() as c:
        for number,roles in [(1,[]),(2,['asset_maker']),(3,['asset_reviewer']),(4,['product_ops','auditor']),(5,['content_ops'])]:
            user=UUID(f'00000000-0000-4000-8000-{number:012}')
            c.execute('INSERT INTO users(id,phone_digest,phone_encrypted,roles) VALUES(%s,%s,%s,%s) ON CONFLICT DO NOTHING',
                      (user,s.secrets.digest('phone','development-user-'+str(number)),s.secrets.encrypt('phone','development-only'),roles))
    print('Created five development users; NFC/AR and pending gameplay flags remain disabled')

if __name__=='__main__': seed()
