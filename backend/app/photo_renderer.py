"""Single-view PNG photo composition, preserves background and product proportions."""
import io
from PIL import Image, ImageOps
from .placement import photo_scale, photo_export_size, png_rotation
from .media_validation import image_info

def compose_png(background,foreground,scale=1.0,x=0.5,y=0.5,yaw=0,pitch=0):
    photo_scale(scale,scale,scale);png_rotation(yaw,pitch)
    if not (0<=x<=1 and 0<=y<=1): raise ValueError('normalized placement required')
    image_info(background);image_info(foreground)
    with Image.open(io.BytesIO(background)) as source,Image.open(io.BytesIO(foreground)) as product:
        canvas=ImageOps.exif_transpose(source).convert('RGBA')
        canvas=canvas.resize(photo_export_size(*canvas.size),Image.Resampling.LANCZOS)
        fg=ImageOps.exif_transpose(product).convert('RGBA')
        # One factor for both dimensions; never a target rectangle from separate drag axes.
        factor=scale*min(canvas.size)/max(fg.size)
        size=(max(1,round(fg.width*factor)),max(1,round(fg.height*factor)))
        fg=fg.resize(size,Image.Resampling.LANCZOS)
        canvas.alpha_composite(fg,(round(canvas.width*x-fg.width/2),round(canvas.height*y-fg.height/2)))
        output=io.BytesIO();canvas.convert('RGB').save(output,format='JPEG',quality=95,exif=b'')
        return output.getvalue()
