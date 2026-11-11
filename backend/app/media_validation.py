import hashlib
import io
import json
import math
import struct
import warnings
from PIL import Image, ImageOps
from .config import MAX_IMAGE_PIXELS, MODEL_SECURITY_MAX_BYTES, MODEL_PACKAGE_BUDGET, MODEL_TRIANGLE_BUDGET, MODEL_TEXTURE_BUDGET
from .placement import assert_rigid_matrix

class Rejected(ValueError): pass

def image_info(data):
    if not (data.startswith(b'\x89PNG\r\n\x1a\n') or data.startswith(b'\xff\xd8\xff')):
        raise Rejected('IMAGE_MAGIC')
    Image.MAX_IMAGE_PIXELS=MAX_IMAGE_PIXELS
    with warnings.catch_warnings():
        warnings.simplefilter('error',Image.DecompressionBombWarning)
        with Image.open(io.BytesIO(data)) as im:
            if im.width*im.height>MAX_IMAGE_PIXELS or getattr(im,'n_frames',1)!=1:
                raise Rejected('IMAGE_RESOURCE_LIMIT')
            size=im.size;fmt=im.format
            im.verify()
        with Image.open(io.BytesIO(data)) as im: im.load()
    return {'kind':'image','format':fmt,'width':size[0],'height':size[1],'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data)}

def sanitize_image(data):
    image_info(data)
    with Image.open(io.BytesIO(data)) as image:
        image=ImageOps.exif_transpose(image).convert('RGB')
        out=io.BytesIO();image.save(out,format='JPEG',quality=92,exif=b'')
        return out.getvalue()

def glb_info(data):
    if len(data)<20 or len(data)>MODEL_SECURITY_MAX_BYTES: raise Rejected('GLB_SIZE')
    magic,version,total=struct.unpack_from('<4sII',data)
    if magic!=b'glTF' or version!=2 or total!=len(data): raise Rejected('GLB_HEADER')
    pos=12;chunks=[]
    while pos<len(data):
        if pos+8>len(data): raise Rejected('GLB_CHUNK')
        length,kind=struct.unpack_from('<II',data,pos);pos+=8
        if length%4 or length>len(data)-pos: raise Rejected('GLB_CHUNK')
        chunks.append((kind,data[pos:pos+length]));pos+=length
    if not chunks or chunks[0][0]!=0x4E4F534A or len(chunks)>2: raise Rejected('GLB_CHUNKS')
    if len(chunks)==2 and chunks[1][0]!=0x004E4942: raise Rejected('GLB_BIN')
    doc=json.loads(chunks[0][1].decode('utf-8'),parse_constant=lambda _: (_ for _ in ()).throw(Rejected('NONFINITE')))
    if doc.get('asset',{}).get('version')!='2.0': raise Rejected('GLTF_VERSION')
    if doc.get('animations') or doc.get('skins'): raise Rejected('DYNAMIC_GEOMETRY_NOT_APPROVED')
    def inspect(v):
        if isinstance(v,dict):
            if 'uri' in v or v.get('extensionsRequired') or v.get('extensionsUsed'): raise Rejected('EXTERNAL_OR_UNREVIEWED_RESOURCE')
            for x in v.values(): inspect(x)
        elif isinstance(v,list):
            for x in v: inspect(x)
        elif isinstance(v,float) and not math.isfinite(v): raise Rejected('NONFINITE')
    inspect(doc)
    nodes=doc.get('nodes',[])
    if len(nodes)>10_000: raise Rejected('NODE_LIMIT')
    parents={}
    for idx,node in enumerate(nodes):
        if node.get('scale',[1,1,1])!=[1,1,1]: raise Rejected('MODEL_SCALE')
        if 'matrix' in node:
            if any(k in node for k in ('scale','rotation','translation')): raise Rejected('MATRIX_TRS')
            assert_rigid_matrix(node['matrix'])
        rotation=node.get('rotation',[0,0,0,1])
        if len(rotation)!=4 or abs(sum(v*v for v in rotation)-1)>1e-6: raise Rejected('ROTATION')
        for child in node.get('children',[]):
            if type(child)!=int or not 0<=child<len(nodes) or child in parents: raise Rejected('NODE_GRAPH')
            parents[child]=idx
    for idx in range(len(nodes)):
        seen=set();current=idx
        while current in parents:
            if current in seen: raise Rejected('NODE_CYCLE')
            seen.add(current);current=parents[current]
    binary=chunks[1][1] if len(chunks)==2 else b''
    buffers=doc.get('buffers',[])
    if len(buffers)>1 or (buffers and not 0<=len(binary)-buffers[0].get('byteLength',-4)<=3): raise Rejected('BUFFER_LENGTH')
    views=doc.get('bufferViews',[])
    for view in views:
        start,length=view.get('byteOffset',0),view.get('byteLength',-1)
        if view.get('buffer')!=0 or type(start)!=int or type(length)!=int or min(start,length)<0 or start+length>len(binary): raise Rejected('BUFFER_VIEW')
    accessors=doc.get('accessors',[]);triangles=0
    for acc in accessors:
        if 'sparse' in acc or acc.get('bufferView',-1) not in range(len(views)): raise Rejected('ACCESSOR')
        components={5120:1,5121:1,5122:2,5123:2,5125:4,5126:4}
        shapes={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT2':4,'MAT3':9,'MAT4':16}
        count=acc.get('count',-1);offset=acc.get('byteOffset',0)
        width=components.get(acc.get('componentType'),0)*shapes.get(acc.get('type'),0)
        view=views[acc['bufferView']];stride=view.get('byteStride',width)
        if type(count)!=int or type(offset)!=int or min(count,offset)<0 or not width or stride<width or offset+(count-1)*stride+width>view['byteLength']:
            raise Rejected('ACCESSOR_BOUNDS')
        if acc['componentType']==5126:
            for index in range(count):
                start=view.get('byteOffset',0)+offset+index*stride
                if any(not math.isfinite(v) for v in struct.unpack_from('<'+'f'*(width//4),binary,start)):
                    raise Rejected('NONFINITE_VERTEX')
    for mesh in doc.get('meshes',[]):
        for primitive in mesh.get('primitives',[]):
            if primitive.get('targets') or mesh.get('weights'): raise Rejected('DYNAMIC_GEOMETRY_NOT_APPROVED')
            if primitive.get('mode',4)!=4: raise Rejected('PRIMITIVE_MODE')
            position=primitive.get('attributes',{}).get('POSITION',-1)
            if type(position)!=int or position not in range(len(accessors)): raise Rejected('POSITION_ACCESSOR')
            positions=accessors[position]
            if positions['componentType']!=5126 or positions['type']!='VEC3': raise Rejected('POSITION_ACCESSOR')
            ai=primitive.get('indices',primitive.get('attributes',{}).get('POSITION',-1))
            if type(ai)!=int or not 0<=ai<len(accessors): raise Rejected('PRIMITIVE_ACCESSOR')
            if accessors[ai]['count']%3: raise Rejected('TRIANGLE_COUNT')
            if 'indices' in primitive:
                index=accessors[ai];code={5121:'B',5123:'H',5125:'I'}.get(index['componentType'])
                if not code or index['type']!='SCALAR': raise Rejected('INDEX_ACCESSOR')
                view=views[index['bufferView']];stride=view.get('byteStride',struct.calcsize(code))
                for i in range(index['count']):
                    start=view.get('byteOffset',0)+index.get('byteOffset',0)+i*stride
                    if struct.unpack_from('<'+code,binary,start)[0]>=positions['count']: raise Rejected('INDEX_BOUNDS')
            triangles+=accessors[ai]['count']//3
    image_reports=[]
    for im in doc.get('images',[]):
        vi=im.get('bufferView',-1)
        if type(vi)!=int or vi not in range(len(views)): raise Rejected('IMAGE_BUFFER_VIEW')
        view=views[vi];start=view.get('byteOffset',0)
        image_reports.append(image_info(binary[start:start+view['byteLength']]))
    return {'kind':'glb','sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data),'triangles':triangles,
            'budget_warnings':[name for name,failed in [('package',len(data)>MODEL_PACKAGE_BUDGET),('triangles',triangles>MODEL_TRIANGLE_BUDGET),('texture',any(max(i['width'],i['height'])>MODEL_TEXTURE_BUDGET for i in image_reports))] if failed],
            'automatic_validation_only':True,'geometry_approval':False}

def validate(data,kind):
    if data.startswith(b'PK'): raise Rejected('ARCHIVE_NOT_ACCEPTED')  # No extraction; ZIP/CAD/USDZ intake is disabled.
    return image_info(data) if kind=='image' else glb_info(data) if kind=='glb' else (_ for _ in ()).throw(Rejected('UNSUPPORTED_MEDIA'))
