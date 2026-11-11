"""Offline GLB -> USDZ sample conversion. Never runs uploaded Blender/Python scripts.
Requires usd-core, trimesh, numpy and Pillow. RealityKit appearance needs device review.
"""
import hashlib
import json
import tempfile
from pathlib import Path
import numpy as np
import trimesh
from pxr import Usd, UsdGeom, UsdShade, Sdf, Gf, UsdUtils, Vt

ROOT = Path(__file__).resolve().parents[1] / 'client/assets/ar'

def convert(name):
    source = ROOT / f'{name}.glb'
    scene = trimesh.load(source, force='scene', process=False)
    with tempfile.TemporaryDirectory(prefix='ottovo-usd-') as directory:
        base = Path(directory)
        stage = Usd.Stage.CreateNew(str(base / 'model.usdc'))
        UsdGeom.SetStageUpAxis(stage, UsdGeom.Tokens.y)
        UsdGeom.SetStageMetersPerUnit(stage, 1.0)
        root = UsdGeom.Xform.Define(stage, '/Model')
        stage.SetDefaultPrim(root.GetPrim())
        for index, node in enumerate(scene.graph.nodes_geometry):
            transform, geometry = scene.graph[node]
            mesh = scene.geometry[geometry].copy()
            mesh.apply_transform(transform)
            prim = UsdGeom.Mesh.Define(stage, f'/Model/Mesh_{index}')
            prim.CreatePointsAttr(Vt.Vec3fArray.FromNumpy(np.asarray(mesh.vertices, dtype=np.float32)))
            prim.CreateFaceVertexCountsAttr([3] * len(mesh.faces))
            prim.CreateFaceVertexIndicesAttr(mesh.faces.reshape(-1).tolist())
            prim.CreateSubdivisionSchemeAttr(UsdGeom.Tokens.none)
            prim.CreateNormalsAttr(Vt.Vec3fArray.FromNumpy(np.asarray(mesh.vertex_normals, dtype=np.float32)))
            prim.SetNormalsInterpolation(UsdGeom.Tokens.vertex)
            prim.CreateDoubleSidedAttr(True)
            mat = getattr(mesh.visual, 'material', None)
            material = UsdShade.Material.Define(stage, f'/Model/Material_{index}')
            shader = UsdShade.Shader.Define(stage, f'/Model/Material_{index}/Surface')
            shader.CreateIdAttr('UsdPreviewSurface')
            color = getattr(mat, 'baseColorFactor', None)
            color = np.array(color if color is not None else [210, 210, 210, 255], dtype=float) / 255
            shader.CreateInput('diffuseColor', Sdf.ValueTypeNames.Color3f).Set(Gf.Vec3f(*color[:3]))
            shader.CreateInput('opacity', Sdf.ValueTypeNames.Float).Set(float(color[3]))
            shader.CreateInput('metallic', Sdf.ValueTypeNames.Float).Set(float(getattr(mat, 'metallicFactor', None) or 0))
            roughness = getattr(mat, 'roughnessFactor', None)
            shader.CreateInput('roughness', Sdf.ValueTypeNames.Float).Set(float(.6 if roughness is None else roughness))
            image = getattr(mat, 'baseColorTexture', None)
            uv = getattr(mesh.visual, 'uv', None)
            if image is not None and uv is not None:
                texture_name = f'texture_{index}.png'
                image.save(base / texture_name)
                tex = UsdShade.Shader.Define(stage, f'/Model/Material_{index}/Texture')
                tex.CreateIdAttr('UsdUVTexture')
                tex.CreateInput('file', Sdf.ValueTypeNames.Asset).Set(Sdf.AssetPath(texture_name))
                tex.CreateInput('sourceColorSpace', Sdf.ValueTypeNames.Token).Set('sRGB')
                tex.CreateOutput('rgb', Sdf.ValueTypeNames.Float3)
                reader = UsdShade.Shader.Define(stage, f'/Model/Material_{index}/UV')
                reader.CreateIdAttr('UsdPrimvarReader_float2')
                reader.CreateInput('varname', Sdf.ValueTypeNames.Token).Set('st')
                reader.CreateOutput('result', Sdf.ValueTypeNames.Float2)
                tex.CreateInput('st', Sdf.ValueTypeNames.Float2).ConnectToSource(reader.ConnectableAPI(), 'result')
                shader.GetInput('diffuseColor').ConnectToSource(tex.ConnectableAPI(), 'rgb')
                UsdGeom.PrimvarsAPI(prim).CreatePrimvar('st', Sdf.ValueTypeNames.TexCoord2fArray, UsdGeom.Tokens.vertex).Set(Vt.Vec2fArray.FromNumpy(np.asarray(uv, dtype=np.float32)))
            material.CreateSurfaceOutput().ConnectToSource(shader.ConnectableAPI(), 'surface')
            UsdShade.MaterialBindingAPI.Apply(prim.GetPrim()).Bind(material)
        stage.GetRootLayer().Save()
        target = ROOT / f'{name}.usdz'
        if not UsdUtils.CreateNewUsdzPackage(Sdf.AssetPath(str(base / 'model.usdc')), str(target)):
            raise RuntimeError('USDZ packaging failed')
        reopened = Usd.Stage.Open(str(target))
        box = UsdGeom.BBoxCache(Usd.TimeCode.Default(), ['default']).ComputeWorldBound(reopened.GetDefaultPrim()).ComputeAlignedRange()
        result = {'dimensions_m': list(box.GetSize()), 'sha256': hashlib.sha256(target.read_bytes()).hexdigest(), 'bytes': target.stat().st_size}
        if not np.allclose(result['dimensions_m'], scene.bounds[1]-scene.bounds[0], atol=1e-5):
            raise RuntimeError('Conversion changed dimensions')
        return result

if __name__ == '__main__':
    manifest = json.loads((ROOT / 'samples.json').read_text())
    for item in manifest['items']:
        item['ios'] = {'file': item['id'] + '.usdz', **convert(item['id'])}
    (ROOT / 'samples.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
    print('USDZ samples generated; metre units and bounds verified')
