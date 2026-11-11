import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

class ValidationFailure(ValueError):
    def __init__(self,reason_code):
        self.reason_code=reason_code
        super().__init__('MEDIA_REJECTED')

def inspect_bytes(data,kind='image',sanitize=False):
    with tempfile.TemporaryDirectory(prefix='ottovo-validate-') as d:
        original=Path(d)/'input';original.write_bytes(data)
        output=Path(d)/'sanitized.jpg'
        # Keep only interpreter module search locations; never inherit application secrets.
        env={'PATH':os.defpath,'PYTHONPATH':os.pathsep.join(sys.path)}
        p=subprocess.run([sys.executable,'-m','app.validator_entry',kind,str(original),str(output) if sanitize else '-'],
                         env=env,cwd=Path(__file__).parents[1],capture_output=True,timeout=10,check=False)
        if p.returncode!=0:
            try: reason=json.loads(p.stdout).get('reason_code','VALIDATOR_FAILED')
            except (ValueError,TypeError): reason='VALIDATOR_FAILED'
            raise ValidationFailure(reason)
        report=json.loads(p.stdout)
        return report,output.read_bytes() if sanitize else None
