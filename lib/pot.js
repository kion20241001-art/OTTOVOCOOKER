function buildPot(T, product, color) {
  const root = new T.Group();
  const r = product.diameter / 2,
    h = product.height;
  const bodyMat = new T.MeshStandardMaterial({
    color: color.value,
    roughness: 0.38,
    metalness: 0.03,
  });
  const rimMat = new T.MeshStandardMaterial({
    color: 0xcec8c0,
    metalness: 0.72,
    roughness: 0.26,
  });
  const handleMat = new T.MeshStandardMaterial({
    color: color.value,
    roughness: 0.48,
    metalness: 0.02,
  });
  function mesh(geometry, material, x = 0, y = 0, z = 0) {
    const m = new T.Mesh(geometry, material);
    m.position.set(x, y, z);
    root.add(m);
    return m;
  }
  const profile = [
    [0.001, 0.003],
    [r * 0.83, 0.003],
    [r * 0.93, 0.012],
    [r * 0.985, h * 0.82],
    [r, h - 0.004],
    [r - 0.003, h],
    [r - 0.007, h - 0.004],
    [r - 0.012, 0.017],
    [0.001, 0.012],
  ].map((v) => new T.Vector2(v[0], v[1]));
  mesh(new T.LatheBufferGeometry(profile, 64), bodyMat);
  mesh(
    new T.CylinderBufferGeometry(r * 0.9, r * 0.9, 0.006, 48),
    bodyMat,
    0,
    0.006,
  );
  for (const side of [-1, 1]) {
    const ear = mesh(
      new T.TorusBufferGeometry(0.027, 0.009, 10, 32),
      handleMat,
      side * (r + 0.026),
      h * 0.78,
    );
    ear.rotation.x = Math.PI / 2;
    ear.scale.x = 1.1;
    ear.scale.y = 0.7;
    mesh(
      new T.BoxBufferGeometry(0.02, 0.016, 0.035),
      handleMat,
      side * (r + 0.004),
      h * 0.78,
    );
  }
  const rim = mesh(
    new T.TorusBufferGeometry(r - 0.003, 0.003, 8, 64),
    rimMat,
    0,
    h,
  );
  rim.rotation.x = Math.PI / 2;
  const lidMat = bodyMat;
  const woodMat = new T.MeshStandardMaterial({
    color: 0xb99166,
    roughness: 0.68,
    metalness: 0,
  });
  const dome = mesh(
    new T.SphereBufferGeometry(
      r - 0.005,
      48,
      16,
      0,
      Math.PI * 2,
      0,
      Math.PI / 2,
    ),
    lidMat,
    0,
    h + 0.003,
  );
  dome.scale.y = 0.17;
  mesh(
    new T.CylinderBufferGeometry(0.014, 0.02, 0.015, 24),
    woodMat,
    0,
    h + 0.034,
  );
  const knob = mesh(
    new T.SphereBufferGeometry(0.021, 24, 12),
    woodMat,
    0,
    h + 0.044,
  );
  knob.scale.y = 0.45;
  const shadowMat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {},
    vertexShader:
      'varying vec2 vUV; void main(){vUV=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader:
      'precision mediump float; varying vec2 vUV; void main(){float d=length(vUV-vec2(0.5))*2.0;float a=exp(-d*d*5.0)*0.18;gl_FragColor=vec4(0.18,0.12,0.12,a);}',
  });
  const shadow = mesh(
    new T.PlaneBufferGeometry(0.39, 0.39),
    shadowMat,
    0,
    0.001,
  );
  shadow.rotation.x = -Math.PI / 2;
  return {
    root,
    setColor(next) {
      bodyMat.color.setHex(next.value);
      handleMat.color.setHex(next.value);
    },
    dispose() {
      const geometries = new Set(),
        materials = new Set();
      root.traverse((node) => {
        if (node.geometry) geometries.add(node.geometry);
        if (node.material) materials.add(node.material);
      });
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
module.exports = { buildPot };
