const { getThree } = require('../vendor/three');
const { buildPot } = require('./pot');
const { canvasSize, validateFrame, finite } = require('./guards');
const { updateCamera, cropFor, intersectTable } = require('./placement');
class Renderer {
  constructor(canvas, rect, product, color, mode, dpi) {
    this.canvas = canvas;
    this.rect = rect;
    this.product = product;
    this.mode = mode;
    this.disposed = false;
    this.placed = false;
    this.tracking = false;
    this.pose = null;
    this.lastFrame = null;
    this.heightOffset = 0.035;
    try {
      this.T = getThree(canvas);
      const T = this.T;
      const size = canvasSize(rect.width, rect.height, dpi);
      canvas.width = size.width;
      canvas.height = size.height;
      this.renderer = new T.WebGLRenderer({
        canvas,
        alpha: false,
        antialias: false,
        preserveDrawingBuffer: true,
        premultipliedAlpha: false
      });
      this.renderer.setSize(size.width, size.height, false);
      this.renderer.autoClear = false;
      this.scene = new T.Scene();
      this.camera = new T.PerspectiveCamera(
        45,
        rect.width / rect.height,
        0.02,
        20
      );
      this.scene.add(new T.HemisphereLight(0xfff7eb, 0x8b7777, 0.9));
      const light = new T.DirectionalLight(0xfffaf3, 0.8);
      light.position.set(-1, 2, 1);
      this.scene.add(light);
      this.pot = buildPot(T, product, color);
      this.pot.root.visible = false;
      this.scene.add(this.pot.root);
      this.backgroundScene = new T.Scene();
      this.backgroundCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
      this.backgroundCamera.position.z = 1;
      this.texture = new T.DataTexture(
        new Uint8Array([245, 240, 234, 255]),
        1,
        1,
        T.RGBAFormat
      );
      this.texture.flipY = true;
      this.texture.needsUpdate = true;
      this.backgroundMaterial = new T.ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        uniforms: {
          frame: { value: this.texture },
          crop: { value: new T.Vector2(1, 1) }
        },
        vertexShader:
          'varying vec2 vUV; void main(){vUV=uv;gl_Position=vec4(position.xy,0.0,1.0);}',
        fragmentShader:
          'precision mediump float; uniform sampler2D frame; uniform vec2 crop; varying vec2 vUV; void main(){vec2 uv=(vUV-vec2(0.5))*crop+vec2(0.5);gl_FragColor=texture2D(frame,uv);}'
      });
      this.backgroundMesh = new T.Mesh(
        new T.PlaneBufferGeometry(2, 2),
        this.backgroundMaterial
      );
      this.backgroundScene.add(this.backgroundMesh);
      if (mode === 'demo') this.setupDemo();
      this.draw();
    } catch (error) {
      try {
        this.dispose();
      } catch (cleanupError) {}
      throw error;
    }
  }
  setupDemo() {
    const T = this.T;
    this.tracking = true;
    this.planeY = 0;
    this.calibrated = true;
    this.demoObjects = [];
    this.camera.position.set(0.38, 0.57, 0.68);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld(true);
    const table = new T.Mesh(
      new T.BoxBufferGeometry(1.3, 0.03, 0.8),
      new T.MeshStandardMaterial({ color: 0xe6ded2, roughness: 0.8 })
    );
    table.position.y = -0.02;
    this.scene.add(table);
    this.demoObjects.push(table);
    const stove = new T.Mesh(
      new T.BoxBufferGeometry(0.67, 0.012, 0.36),
      new T.MeshStandardMaterial({ color: 0x39383a, roughness: 0.4 })
    );
    stove.position.y = -0.003;
    this.scene.add(stove);
    this.demoObjects.push(stove);
    for (const x of [-0.17, 0.17]) {
      const ring = new T.Mesh(
        new T.TorusBufferGeometry(0.075, 0.008, 10, 48),
        new T.MeshStandardMaterial({ color: 0x171719, roughness: 0.65 })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, 0.007, 0);
      this.scene.add(ring);
      this.demoObjects.push(ring);
      const cap = new T.Mesh(
        new T.CylinderBufferGeometry(0.036, 0.036, 0.01, 32),
        new T.MeshStandardMaterial({ color: 0x202023, roughness: 0.6 })
      );
      cap.position.set(x, 0.006, 0);
      this.scene.add(cap);
      this.demoObjects.push(cap);
    }
  }
  setPose(pose) {
    if (this.disposed) return;
    this.pose = pose;
    this.tracking = true;
    this.updateProjection();
    this.draw();
  }
  updateProjection() {
    if (!this.pose || !this.lastFrame || this.mode === 'demo') return;
    const crop = cropFor(
      this.lastFrame.width,
      this.lastFrame.height,
      this.rect.width,
      this.rect.height
    );
    updateCamera(this.T, this.camera, this.pose, crop);
  }
  frame(frame) {
    if (this.disposed || !validateFrame(frame)) return;
    this.lastFrame = frame;
    this.texture.image = {
      data: new Uint8Array(frame.data),
      width: frame.width,
      height: frame.height
    };
    this.texture.needsUpdate = true;
    const crop = cropFor(
      frame.width,
      frame.height,
      this.rect.width,
      this.rect.height
    );
    this.backgroundMaterial.uniforms.crop.value.set(crop.x, crop.y);
    this.updateProjection();
    this.draw();
  }
  setTracking(tracking) {
    if (this.disposed) return;
    this.tracking = !!tracking;
    this.draw();
  }
  calibrate(cameraHeightCm) {
    if (this.disposed || !this.tracking || !finite(cameraHeightCm, 15, 120))
      return false;
    if (this.mode !== 'demo' && (!this.pose || !this.lastFrame)) return false;
    const position = new this.T.Vector3().setFromMatrixPosition(
      this.camera.matrixWorld
    );
    this.planeY = this.mode === 'demo' ? 0 : position.y - cameraHeightCm / 100;
    this.calibrated = true;
    this.placed = false;
    this.draw();
    return true;
  }
  place(x, y) {
    if (this.disposed || !this.tracking || !this.calibrated) return false;
    this.camera.updateMatrixWorld(true);
    const hit = intersectTable(
      this.T,
      this.camera,
      x,
      y,
      this.rect,
      this.planeY
    );
    if (!hit) return false;
    this.anchor = hit;
    this.placed = true;
    this.applyPosition();
    this.draw();
    return true;
  }
  applyPosition() {
    if (this.anchor)
      this.pot.root.position.set(
        this.anchor.x,
        this.anchor.y + this.heightOffset,
        this.anchor.z
      );
  }
  setOffset(cm) {
    if (!finite(cm, 0, 10)) return;
    this.heightOffset = cm / 100;
    this.applyPosition();
    this.draw();
  }
  setYaw(degrees) {
    if (!finite(degrees, -180, 180)) return;
    this.pot.root.rotation.y = (degrees * Math.PI) / 180;
    this.draw();
  }
  setColor(color) {
    if (this.disposed) return;
    this.pot.setColor(color);
    this.draw();
  }
  reset() {
    if (this.disposed) return;
    this.placed = false;
    this.anchor = null;
    this.draw();
  }
  draw() {
    if (this.disposed || !this.renderer) return;
    this.pot.root.visible = this.placed && this.tracking;
    this.renderer.setClearColor(this.mode === 'demo' ? 0xf2eae0 : 0xeee7e1, 1);
    this.renderer.clear(true, true, true);
    if (this.mode !== 'demo' && this.lastFrame) {
      this.renderer.render(this.backgroundScene, this.backgroundCamera);
      this.renderer.clearDepth();
    }
    this.renderer.render(this.scene, this.camera);
  }
  snapshot() {
    if (
      this.disposed ||
      this.mode !== 'live' ||
      !this.lastFrame ||
      !this.placed ||
      !this.tracking
    )
      throw new Error('No live placement to save');
    this.draw();
    if (typeof this.canvas.toDataURL !== 'function')
      throw new Error('Canvas export unsupported');
    return this.canvas.toDataURL('image/png');
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.lastFrame = null;
    this.pose = null;
    const geometry = new Set(),
      material = new Set();
    for (const scene of [this.scene, this.backgroundScene])
      if (scene)
        scene.traverse((node) => {
          if (node.geometry) geometry.add(node.geometry);
          if (node.material) material.add(node.material);
        });
    geometry.forEach((item) => item.dispose());
    material.forEach((item) => item.dispose());
    if (this.texture) this.texture.dispose();
    // Keep the canvas context reusable when this page resumes or retries.
    // Geometries, materials, textures and Three's caches are released above.
    if (this.renderer) this.renderer.dispose();
    this.renderer = null;
    this.canvas = null;
  }
}
module.exports = { Renderer };
