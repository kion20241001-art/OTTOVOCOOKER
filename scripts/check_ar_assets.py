"""Offline contract check for bundled static samples; not camera/device acceptance.
Run with: python scripts/check_ar_assets.py (usd-core, trimesh, numpy required).
"""
import hashlib
import json
import struct
import zipfile
from pathlib import Path
import numpy as np
import trimesh
from pxr import Usd, UsdGeom, UsdUtils

root = Path(__file__).resolve().parents[1] / 'client/assets/ar'
manifest = json.loads((root / 'samples.json').read_text())
assert manifest['pot_reference']['outer_diameter_mm'] == 280
assert manifest['pot_reference']['actual_nominal_size_is_inner_diameter'] is True
for item in manifest['items']:
    glb = root / item['glb']
    raw = glb.read_bytes()
    assert len(raw) == item['bytes'] and hashlib.sha256(raw).hexdigest() == item['sha256']
    assert raw[:4] == b'glTF' and struct.unpack_from('<I', raw, 4)[0] == 2
    length, kind = struct.unpack_from('<II', raw, 12)
    assert kind == 0x4e4f534a
    data = json.loads(raw[20:20+length])
    assert not data.get('animations') and not data.get('skins')
    assert all('uri' not in x for x in data.get('buffers', []))
    assert all('uri' not in x for x in data.get('images', []))
    scene = trimesh.load(glb, force='scene', process=False)
    assert np.allclose(scene.bounds[1]-scene.bounds[0], item['dimensions_m'], atol=1e-5)
    assert abs(scene.bounds[0][1]) < 1e-5, 'Origin must contact plane at Y=0'
    assert sum(len(g.faces) for g in scene.geometry.values()) <= 100000
    if item['id'] == 'pot':
        transform, geometry = scene.graph['Pot_body_280x150_base195']
        body = scene.geometry[geometry].copy()
        body.apply_transform(transform)
        assert np.allclose(body.extents, [.280, .150, .280], atol=1e-5)
        bottom = body.vertices[body.vertices[:, 1] < 1e-5]
        assert np.allclose(np.ptp(bottom, axis=0), [.195, 0, .195], atol=1e-5)
    usdz = root / item['ios']['file']
    raw = usdz.read_bytes()
    assert len(raw) == item['ios']['bytes'] and hashlib.sha256(raw).hexdigest() == item['ios']['sha256']
    with zipfile.ZipFile(usdz) as archive:
        for info in archive.infolist():
            assert info.compress_type == zipfile.ZIP_STORED
            assert not Path(info.filename).is_absolute() and '..' not in Path(info.filename).parts
            n, e = struct.unpack_from('<HH', raw, info.header_offset+26)
            assert (info.header_offset+30+n+e) % 64 == 0, 'USDZ entries need 64-byte alignment'
    stage = Usd.Stage.Open(str(usdz))
    assert UsdGeom.GetStageUpAxis(stage) == 'Y' and UsdGeom.GetStageMetersPerUnit(stage) == 1
    assert not UsdUtils.ComputeAllDependencies(str(usdz))[2], 'Unresolved external dependency'
    box = UsdGeom.BBoxCache(0, [UsdGeom.Tokens.default_]).ComputeWorldBound(stage.GetDefaultPrim()).ComputeAlignedBox()
    assert np.allclose(box.GetSize(), scene.bounds[1]-scene.bounds[0], atol=1e-5)
    assert item['sample_only'] and not item['animated']
    print(item['id'], 'PASS: digest, static geometry, metres, floor origin, USDZ dependencies and dimensions')
