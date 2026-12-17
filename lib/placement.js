const runtime = require('../config/runtime');
const { finite, ndc, matrix } = require('./guards');
function setMatrix(T, raw, order = runtime.matrixOrder) {
  if (!matrix(raw)) throw new Error('Invalid tracking matrix');
  const m = new T.Matrix4();
  if (order === 'row-major') m.set(...raw);
  else m.fromArray(raw);
  if (!Number.isFinite(m.determinant()) || Math.abs(m.determinant()) < 1e-10)
    throw new Error('Singular tracking matrix');
  return m;
}
function updateCamera(T, camera, pose, crop, options = runtime) {
  let world = setMatrix(T, pose.view, options.matrixOrder);
  if (options.viewConvention === 'world-to-camera') world.invert();
  const unit = options.worldUnitsPerMeter;
  if (!finite(unit, 0.001, 10000)) throw new Error('Invalid native unit scale');
  for (const i of [12, 13, 14]) world.elements[i] /= unit;
  const projection = setMatrix(T, pose.projection, options.matrixOrder);
  for (const i of [0, 4, 8, 12]) projection.elements[i] /= crop.x;
  for (const i of [1, 5, 9, 13]) projection.elements[i] /= crop.y;
  camera.matrixAutoUpdate = false;
  camera.matrix.copy(world);
  camera.matrixWorld.copy(world);
  camera.matrixWorldInverse.copy(world).invert();
  camera.projectionMatrix.copy(projection);
  camera.projectionMatrixInverse.copy(projection).invert();
}
function cropFor(frameWidth, frameHeight, viewWidth, viewHeight) {
  const source = frameWidth / frameHeight,
    target = viewWidth / viewHeight;
  return target > source
    ? { x: 1, y: source / target }
    : { x: target / source, y: 1 };
}
function intersectTable(T, camera, x, y, rect, planeY) {
  const point = ndc(x, y, rect);
  if (!point || !finite(planeY, -100, 100)) return null;
  const raycaster = new T.Raycaster();
  raycaster.setFromCamera(point, camera);
  const plane = new T.Plane(new T.Vector3(0, 1, 0), -planeY),
    hit = new T.Vector3();
  if (!raycaster.ray.intersectPlane(plane, hit)) return null;
  const distance = raycaster.ray.origin.distanceTo(hit);
  if (
    !finite(distance, 0.12, 2.5) ||
    ![hit.x, hit.y, hit.z].every((v) => finite(v, -100, 100))
  )
    return null;
  return hit;
}
module.exports = { setMatrix, updateCamera, cropFor, intersectTable };
