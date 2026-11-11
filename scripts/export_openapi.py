import base64
import os
import sys
from pathlib import Path
import yaml

root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'backend'))
from app.api import create_app
from app.config import Settings

settings=Settings('postgresql://unused',os.urandom(32).hex(),base64.urlsafe_b64encode(os.urandom(32)).decode(),media_root=root/'.local/export')
doc=create_app(settings).openapi()

def to_30(node):
    if isinstance(node,list): return [to_30(x) for x in node]
    if not isinstance(node,dict): return node
    node={k:to_30(v) for k,v in node.items() if k not in ('$schema',)}
    if 'const' in node: node['enum']=[node.pop('const')]
    for name,bound in [('exclusiveMinimum','minimum'),('exclusiveMaximum','maximum')]:
        if name in node and not isinstance(node[name],bool): node[bound]=node[name];node[name]=True
    if 'anyOf' in node:
        non_null=[n for n in node['anyOf'] if n.get('type')!='null']
        if len(non_null)==1 and len(node['anyOf'])==2:
            node.pop('anyOf');node.update(non_null[0]);node['nullable']=True
    return node

doc=to_30(doc);doc['openapi']='3.0.3'
doc['servers']=[{'url':'https://api.example.invalid','description':'Replace with configured development/staging/production origin'}]
schemas=doc['components']['schemas']
schemas['TaskStatus']={'type':'string','enum':['uploading','accepted','queued','running','succeeded','failed','cancelled']}
schemas['ErrorResponse']={'type':'object','required':['error','request_id'],'properties':{'request_id':{'type':'string','format':'uuid'},'error':{'type':'object','required':['code','title','detail','button'],'properties':{k:{'type':'string'} for k in ['code','title','detail','button']}}}}
schemas['ActivationResult']={'type':'object','required':['activation_id','character_id','sale_style_id','next_page'],'properties':{**{k:{'type':'string','format':'uuid'} for k in ['activation_id','character_id','sale_style_id']},'next_page':{'type':'string','enum':['P04','P06']}}}
schemas['TaskResult']={'type':'object','properties':{'id':{'type':'string','format':'uuid'},'task_id':{'type':'string','format':'uuid'},'status':{'$ref':'#/components/schemas/TaskStatus'},'cancellable':{'type':'boolean','enum':[False]},'attempts':{'type':'integer'},'error_code':{'type':'string','nullable':True}}}
schemas['Manifest']={'type':'object','required':['release_id','sale_style_id','runtime_unit','local_scale','asset','measurements_mm'],'properties':{'release_id':{'type':'string','format':'uuid'},'sale_style_id':{'type':'string','format':'uuid'},'runtime_unit':{'type':'string','enum':['m']},'local_scale':{'type':'array','items':{'type':'number','enum':[1]},'minItems':3,'maxItems':3},'origin':{'type':'string','enum':['bottom_contact_center']},'measurements_mm':{'type':'object','additionalProperties':{'type':'integer'}},'asset':{'type':'object','required':['id','format','sha256','url'],'properties':{'id':{'type':'string','format':'uuid'},'format':{'type':'string','enum':['glb','usdz']},'sha256':{'type':'string','pattern':'^[a-f0-9]{64}$'},'url':{'type':'string','format':'uri'}}}}}
doc['components']['securitySchemes']={'BearerAuth':{'type':'http','scheme':'bearer','description':'Opaque short-lived access token; owner always derived server-side'}}
public={'/health','/config','/catalog/products','/styles/{style_id}/ar-manifest','/auth/sms','/auth/login','/auth/refresh','/dev/auth/login','/dev/downloads/{media_id}','/life-scenes/current','/life-scenes/{scene_id}/{variant}'}
for path,methods in doc['paths'].items():
    for method,op in methods.items():
        if path not in public: op['security']=[{'BearerAuth':[]}]
        op['responses'].update({str(code):{'description':'Friendly error; private technical cause retained server-side','content':{'application/json':{'schema':{'$ref':'#/components/schemas/ErrorResponse'}}}} for code in (401,403,404,409,422,429,503)})
        if path=='/activations': op['responses']['200']['content']['application/json']['schema']={'$ref':'#/components/schemas/ActivationResult'}
        if path=='/styles/{style_id}/ar-manifest': op['responses']['200']['content']['application/json']['schema']={'$ref':'#/components/schemas/Manifest'}
        if path=='/generation-tasks/{task_id}': op['responses']['200']['content']['application/json']['schema']={'$ref':'#/components/schemas/TaskResult'}
        if path=='/admin/v1/life-scenes/{scene_id}/video':
            op['requestBody']={'required':True,'content':{'video/mp4':{'schema':{'type':'string','format':'binary'}}}}
        if path=='/life-scenes/{scene_id}/{variant}':
            op['responses']['200']={'description':'Signed published media','content':{mime:{'schema':{'type':'string','format':'binary'}} for mime in ('video/mp4','image/jpeg')}}
            op['responses']['206']={'description':'Partial content for video byte-range playback'}
(root/'contracts').mkdir(exist_ok=True)
(root/'contracts'/'openapi.yaml').write_text(yaml.safe_dump(doc,allow_unicode=True,sort_keys=False))
print('Exported OpenAPI 3.0.3:',len(doc['paths']),'paths')
