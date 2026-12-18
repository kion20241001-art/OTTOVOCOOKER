import hashlib
from pathlib import Path
from psycopg import connect
from .config import Settings

def migrate(url):
    with connect(url) as c:
        c.execute('SELECT pg_advisory_xact_lock(%s)', (644812907,))
        c.execute('CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz DEFAULT now())')
        for path in sorted((Path(__file__).parents[1] / 'migrations').glob('*.sql')):
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            old = c.execute('SELECT sha256 FROM schema_migrations WHERE name=%s', (path.name,)).fetchone()
            if old:
                if old[0] != digest:
                    raise RuntimeError('Applied migration changed: ' + path.name)
                continue
            c.execute(path.read_text())
            c.execute('INSERT INTO schema_migrations(name,sha256) VALUES(%s,%s)', (path.name,digest))

if __name__ == '__main__':
    migrate(Settings.from_env().database_url)
