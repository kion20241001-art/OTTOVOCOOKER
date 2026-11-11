"""SQL IO only. Transactions are opened by Service, never committed here."""
from psycopg import connect, sql
from psycopg.rows import dict_row
from .errors import DomainError
from .sql_queries import QUERIES

OWNED_TABLES = {'media', 'memories', 'generation_tasks', 'pantry_items', 'meals', 'characters', 'notes', 'story_instances'}

class Repository:
    def __init__(self, database_url):
        self.database_url = database_url

    def connect(self):
        return connect(self.database_url, row_factory=dict_row)

    def operation_record(self,c,table,owner,operation):
        if table not in {'pantry_items','meals','media','notes'}: raise ValueError('table not allowed')
        query=sql.SQL('SELECT * FROM {} WHERE owner_user_id=%s AND operation_id=%s').format(sql.Identifier(table))
        return self.one(c,query,(owner,operation))

    @staticmethod
    def execute(c,query,params=()):
        statement=QUERIES.get(query,query) if isinstance(query,str) else query
        return c.execute(statement,params)

    @staticmethod
    def one(c, query, params=()):
        return Repository.execute(c,query,params).fetchone()

    @staticmethod
    def all(c, query, params=()):
        return Repository.execute(c,query,params).fetchall()

    def owned(self, c, table, entity_id, owner, lock=False):
        if table not in OWNED_TABLES:
            raise ValueError('table not allowed')
        query = sql.SQL('SELECT * FROM {} WHERE id=%s AND owner_user_id=%s {}').format(sql.Identifier(table),sql.SQL('FOR UPDATE' if lock else ''))
        row = self.one(c, query, (entity_id, owner))
        if not row:
            raise DomainError('NOT_FOUND', 404)
        return row

    def feature(self, c, name):
        row = self.one(c, 'SELECT enabled FROM feature_flags WHERE name=%s', (name,))
        if not row or not row['enabled']:
            raise DomainError('FEATURE_DISABLED', 404)
