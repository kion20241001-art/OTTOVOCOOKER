"""Executable transform policy. Native renderer must enforce the same guard per frame."""
import math
from .config import UNIT_SCALE

def assert_rigid_matrix(matrix):
    if len(matrix)!=16 or not all(math.isfinite(float(n)) for n in matrix):
        raise ValueError('invalid transform')
    if any(abs(matrix[i])>1e-6 for i in (3,7,11)) or abs(matrix[15]-1)>1e-6:
        raise ValueError('projective transform')
    cols=[matrix[i:i+3] for i in (0,4,8)]
    for i,a in enumerate(cols):
        for j,b in enumerate(cols):
            if abs(sum(x*y for x,y in zip(a,b))-(1 if i==j else 0))>1e-6:
                raise ValueError('scale or shear')
    a,b,c=cols
    det=a[0]*(b[1]*c[2]-b[2]*c[1])-b[0]*(a[1]*c[2]-a[2]*c[1])+c[0]*(a[1]*b[2]-a[2]*b[1])
    if abs(det-1)>1e-6:
        raise ValueError('negative scale')

def real_size_scale(ancestors,requested_pinch=1):
    for matrix in ancestors: assert_rigid_matrix(matrix)
    # Gesture magnitude never enters product transform. Unknown ancestor scale fails closed.
    return UNIT_SCALE

def photo_scale(x,y,z):
    if not all(math.isfinite(v) and v>0 for v in (x,y,z)) or max(x,y,z)-min(x,y,z)>1e-9:
        raise ValueError('uniform positive photo scale required')
    return x,y,z

def photo_export_size(width,height,max_edge=4096):
    if min(width,height)<=0: raise ValueError('invalid background size')
    factor=min(1,max_edge/max(width,height))
    return round(width*factor),round(height*factor)

def png_rotation(yaw,pitch):
    if yaw!=0 or pitch!=0: raise ValueError('PNG supports one viewing angle')
