"""Validate migrations with PostgreSQL single-user mode when sockets are unavailable.
This checks real DDL/constraints; it does NOT replace concurrent integration tests.
"""
import os
import re
import subprocess
import tempfile
from pathlib import Path
import pgserver
import pglast

root=Path(__file__).resolve().parents[1]
binary=Path(pgserver.__file__).parent/'pginstall'/'bin'
statements=[]
for path in sorted((root/'backend'/'migrations').glob('*.sql')):
    statements.extend(pglast.split(path.read_text()))
assert all('--' not in s for s in statements), 'Preserve SQL comments before whitespace normalization'
with tempfile.TemporaryDirectory(prefix='ottovo-sql-') as directory:
    data=Path(directory)/'data'
    init=subprocess.run([str(binary/'initdb'),'-D',str(data),'--no-locale','-A','trust','-U','ottovo'],capture_output=True,text=True)
    if init.returncode: raise RuntimeError(init.stderr)
    commands='\n\n'.join(' '.join(s.split())+';' for s in statements)+'\n\n'
    commands+="SELECT count(*) AS table_count FROM information_schema.tables WHERE table_schema='public';\n\n"
    result=subprocess.run([str(binary/'postgres'),'--single','-j','-D',str(data),'postgres'],input=commands,text=True,capture_output=True,timeout=30)
    text=result.stdout+'\n'+result.stderr
    if result.returncode or re.search(r'\b(ERROR|FATAL|PANIC):',text):
        raise RuntimeError('\n'.join(line for line in text.splitlines() if re.search(r'\b(ERROR|FATAL|PANIC):',line)))
    print('PostgreSQL single-user DDL validation passed:',len(statements),'statements; concurrency NOT tested')
