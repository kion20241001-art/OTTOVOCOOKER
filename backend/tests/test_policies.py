import io
import json
import struct
import zipfile
from datetime import datetime,timezone
import pytest
from PIL import Image
from app.placement import real_size_scale,photo_scale,photo_export_size,png_rotation
from app.photo_renderer import compose_png
from app.sandbox import inspect_bytes
from app.services import quantity,next_reply_slot
from app.errors import DomainError

IDENTITY=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]

def glb(doc):
    data=json.dumps({'asset':{'version':'2.0'},**doc},separators=(',',':')).encode()
    data+=b' '*((-len(data))%4)
    return struct.pack('<4sII',b'glTF',2,20+len(data))+struct.pack('<II',len(data),0x4E4F534A)+data

def test_A06_pinch_and_ancestor_scaling():
    for pinch in (0.001,0.5,1,2,999): assert real_size_scale([IDENTITY],pinch)==(1,1,1)
    for magnitude in (-1,0.5,2):
        m=IDENTITY.copy();m[0]=magnitude
        with pytest.raises(ValueError): real_size_scale([m],2)
    with pytest.raises(ValueError): inspect_bytes(glb({'nodes':[{'children':[1]},{'scale':[2,2,2]}]}),'glb')
    with pytest.raises(ValueError): inspect_bytes(glb({'nodes':[{'matrix':[2,0,0,0,0,2,0,0,0,0,2,0,0,0,0,1]}]}),'glb')

def test_A07_photo_uniform_scale_and_rotation_export():
    assert photo_scale(2,2,2)==(2,2,2)
    for values in ((1,2,1),(-1,-1,-1),(1,float('nan'),1)):
        with pytest.raises(ValueError): photo_scale(*values)
    with pytest.raises(ValueError): png_rotation(0.5,0)
    for width,height in ((1200,800),(800,1200),(6000,4000)):
        w,h=photo_export_size(width,height)
        assert abs(w/h-width/height)<0.001
        bg=io.BytesIO();fg=io.BytesIO()
        Image.new('RGB',(width,height),'white').save(bg,format='PNG')
        Image.new('RGBA',(200,100),(0,0,0,255)).save(fg,format='PNG')
        out=Image.open(io.BytesIO(compose_png(bg.getvalue(),fg.getvalue(),scale=.3)))
        assert out.size==(w,h)
        # Inspect actual exported pixels, not just the transform's own return value.
        mask=out.convert('L').point(lambda p:255 if p<50 else 0)
        x0,y0,x1,y1=mask.getbbox()
        assert abs((x1-x0)/(y1-y0)-2)<.04

def test_U20_external_uri_zip_bomb_and_traversal_rejected(tmp_path):
    for uri in ('http://169.254.169.254/latest/meta-data/','file:///etc/passwd','../secret.bin','data:application/octet-stream;base64,AAAA'):
        with pytest.raises(ValueError): inspect_bytes(glb({'buffers':[{'uri':uri,'byteLength':1}]}),'glb')
    b=io.BytesIO()
    with zipfile.ZipFile(b,'w',zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('../../escape.txt',b'0'*4_000_000)
    with pytest.raises(ValueError): inspect_bytes(b.getvalue(),'glb')
    assert not (tmp_path/'escape.txt').exists()
    with pytest.raises(ValueError): inspect_bytes(b'GIF89a' + b'\x00'*20,'image')

def test_actual_bytes_magic_hash_and_image_parse():
    b=io.BytesIO();Image.new('RGB',(31,17),'red').save(b,format='PNG')
    report,clean=inspect_bytes(b.getvalue(),'image',True)
    assert report['format']=='PNG' and report['width']==31 and clean.startswith(b'\xff\xd8\xff')
    with pytest.raises(ValueError): inspect_bytes(b.getvalue()[:20],'image')

def test_decimal_strings_no_float_or_implicit_fraction():
    assert quantity('500000')==500000 and quantity('1.00')==1
    for text in (0.1,'NaN','0.1','Infinity','-1'):
        with pytest.raises(DomainError): quantity(text)

def test_U15_reply_slot_avoids_quiet_hours():
    for hour in (0,3,6,7,23):
        start=datetime(2026,11,7,hour,30,tzinfo=timezone.utc)
        target=next_reply_slot(start,'UTC')
        assert target>start and target.hour>=7

def test_glb_budget_is_target_not_an_ar_approval():
    report,_=inspect_bytes(glb({'nodes':[{}]}),'glb')
    assert report['automatic_validation_only'] and not report['geometry_approval']

def test_cookware_animated_scale_is_not_static_geometry():
    with pytest.raises(ValueError): inspect_bytes(glb({'nodes':[{}],'animations':[{'channels':[{'target':{'node':0,'path':'scale'}}]}]}),'glb')
