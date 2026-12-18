import base64
import secrets
from pathlib import Path

root=Path(__file__).resolve().parents[1]
path=root/'.env'
if path.exists(): raise SystemExit('Existing .env preserved')
password=secrets.token_urlsafe(32);redis=secrets.token_urlsafe(32)
values={'POSTGRES_PASSWORD':password,'REDIS_PASSWORD':redis,'TOKEN_PEPPER':secrets.token_urlsafe(48),
        'PHONE_ENCRYPTION_KEY':base64.urlsafe_b64encode(secrets.token_bytes(32)).decode(),
        'DATABASE_URL':f'postgresql://ottovo:{password}@localhost:5432/ottovo',
        'CELERY_BROKER_URL':f'redis://:{redis}@localhost:6379/0'}
lines=[]
for line in (root/'.env.example').read_text().splitlines():
    key=line.partition('=')[0]
    lines.append(key+'='+values[key] if key in values else line)
if not any(line.startswith('REDIS_PASSWORD=') for line in lines): lines.append('REDIS_PASSWORD='+redis)
path.write_text('\n'.join(lines)+'\n');path.chmod(0o600)
print('Created local .env with random development credentials; secrets were not printed')
