from pathlib import Path
import yaml
from openapi_spec_validator import validate

path=Path(__file__).resolve().parents[1]/'contracts'/'openapi.yaml'
doc=yaml.safe_load(path.read_text())
validate(doc)
print('OpenAPI',doc['openapi'],'valid;',len(doc['paths']),'paths')
