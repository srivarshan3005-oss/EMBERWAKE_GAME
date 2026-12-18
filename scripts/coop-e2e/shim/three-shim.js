// TEST-ONLY functional subset of three.js so the real EMBERWAKE game code can boot in headless Chromium
// where the real `three` package cannot be installed. Rendering is a no-op; math types used for game logic are real.
const noopFn = function () { return undefined; };
function loose(obj) {
  return new Proxy(obj, {
    get(t, p, r) {
      if (p in t) return Reflect.get(t, p, r);
      if (typeof p === 'symbol' || p === 'then' || p === 'toJSON') return undefined;
      const f = function () { return r; };
      return new Proxy(f, { get: (ft, fp) => (fp in ft ? ft[fp] : undefined), set: () => true });
    },
  });
}
export class Vector2 { constructor(x = 0, y = 0) { this.x = x; this.y = y; } set(x, y) { this.x = x; this.y = y; return this; } copy(v) { this.x = v.x; this.y = v.y; return this; } clone() { return new Vector2(this.x, this.y); } length() { return Math.hypot(this.x, this.y); } }
export class Vector3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  setScalar(s) { this.x = this.y = this.z = s; return this; }
  copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  clone() { return new Vector3(this.x, this.y, this.z); }
  add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
  sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
  subVectors(a, b) { this.x = a.x - b.x; this.y = a.y - b.y; this.z = a.z - b.z; return this; }
  addVectors(a, b) { this.x = a.x + b.x; this.y = a.y + b.y; this.z = a.z + b.z; return this; }
  multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
  divideScalar(s) { return this.multiplyScalar(1 / s); }
  length() { return Math.hypot(this.x, this.y, this.z); }
  lengthSq() { return this.x * this.x + this.y * this.y + this.z * this.z; }
  normalize() { const l = this.length() || 1; return this.divideScalar(l); }
  distanceTo(v) { return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z); }
  distanceToSquared(v) { return (this.x - v.x) ** 2 + (this.y - v.y) ** 2 + (this.z - v.z) ** 2; }
  dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
  cross(v) { const { x, y, z } = this; this.x = y * v.z - z * v.y; this.y = z * v.x - x * v.z; this.z = x * v.y - y * v.x; return this; }
  lerp(v, t) { this.x += (v.x - this.x) * t; this.y += (v.y - this.y) * t; this.z += (v.z - this.z) * t; return this; }
  lerpVectors(a, b, t) { return this.copy(a).lerp(b, t); }
  setFromMatrixPosition(m) { const e = m.elements; this.x = e[12]; this.y = e[13]; this.z = e[14]; return this; }
  applyQuaternion(q) { const { x, y, z } = this; const qx = q.x, qy = q.y, qz = q.z, qw = q.w; const ix = qw * x + qy * z - qz * y, iy = qw * y + qz * x - qx * z, iz = qw * z + qx * y - qy * x, iw = -qx * x - qy * y - qz * z; this.x = ix * qw + iw * -qx + iy * -qz - iz * -qy; this.y = iy * qw + iw * -qy + iz * -qx - ix * -qz; this.z = iz * qw + iw * -qz + ix * -qy - iy * -qx; return this; }
  applyEuler(e) { return this.applyQuaternion(new Quaternion().setFromEuler(e)); }
  applyAxisAngle(axis, angle) { return this.applyQuaternion(new Quaternion().setFromAxisAngle(axis, angle)); }
  applyMatrix4(m) { const e = m.elements; const { x, y, z } = this; const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]); this.x = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w; this.y = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w; this.z = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w; return this; }
  fromArray(a, o = 0) { this.x = a[o]; this.y = a[o + 1]; this.z = a[o + 2]; return this; }
  toArray(a = [], o = 0) { a[o] = this.x; a[o + 1] = this.y; a[o + 2] = this.z; return a; }
  equals(v) { return this.x === v.x && this.y === v.y && this.z === v.z; }
  project() { return this; } unproject() { return this; }
}
export class Euler { constructor(x = 0, y = 0, z = 0, order = 'XYZ') { this.x = x; this.y = y; this.z = z; this.order = order; } set(x, y, z, o) { this.x = x; this.y = y; this.z = z; if (o) this.order = o; return this; } copy(e) { this.x = e.x; this.y = e.y; this.z = e.z; this.order = e.order; return this; } clone() { return new Euler(this.x, this.y, this.z, this.order); } }
export class Quaternion {
  constructor(x = 0, y = 0, z = 0, w = 1) { this.x = x; this.y = y; this.z = z; this.w = w; }
  set(x, y, z, w) { this.x = x; this.y = y; this.z = z; this.w = w; return this; }
  copy(q) { this.x = q.x; this.y = q.y; this.z = q.z; this.w = q.w; return this; }
  clone() { return new Quaternion(this.x, this.y, this.z, this.w); }
  setFromAxisAngle(a, ang) { const s = Math.sin(ang / 2); this.x = a.x * s; this.y = a.y * s; this.z = a.z * s; this.w = Math.cos(ang / 2); return this; }
  setFromEuler(e) { const c1 = Math.cos(e.x / 2), c2 = Math.cos(e.y / 2), c3 = Math.cos(e.z / 2), s1 = Math.sin(e.x / 2), s2 = Math.sin(e.y / 2), s3 = Math.sin(e.z / 2); this.x = s1 * c2 * c3 + c1 * s2 * s3; this.y = c1 * s2 * c3 - s1 * c2 * s3; this.z = c1 * c2 * s3 + s1 * s2 * c3; this.w = c1 * c2 * c3 - s1 * s2 * s3; return this; }
  multiply(q) { const { x: ax, y: ay, z: az, w: aw } = this; this.x = ax * q.w + aw * q.x + ay * q.z - az * q.y; this.y = ay * q.w + aw * q.y + az * q.x - ax * q.z; this.z = az * q.w + aw * q.z + ax * q.y - ay * q.x; this.w = aw * q.w - ax * q.x - ay * q.y - az * q.z; return this; }
  slerp(q, t) { return this.set(this.x + (q.x - this.x) * t, this.y + (q.y - this.y) * t, this.z + (q.z - this.z) * t, this.w + (q.w - this.w) * t); }
  normalize() { const l = Math.hypot(this.x, this.y, this.z, this.w) || 1; this.x /= l; this.y /= l; this.z /= l; this.w /= l; return this; }
}
export class Matrix4 {
  constructor() { this.elements = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }
  identity() { this.elements = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; return this; }
  copy(m) { this.elements = [...m.elements]; return this; } clone() { return new Matrix4().copy(this); }
  makeTranslation(x, y, z) { this.identity(); this.elements[12] = x; this.elements[13] = y; this.elements[14] = z; return this; }
  makeScale(x, y, z) { this.identity(); this.elements[0] = x; this.elements[5] = y; this.elements[10] = z; return this; }
  compose(p, q, s) { const { x, y, z, w } = q; const x2 = x + x, y2 = y + y, z2 = z + z; const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2; const e = this.elements; e[0] = (1 - (yy + zz)) * s.x; e[1] = (xy + wz) * s.x; e[2] = (xz - wy) * s.x; e[3] = 0; e[4] = (xy - wz) * s.y; e[5] = (1 - (xx + zz)) * s.y; e[6] = (yz + wx) * s.y; e[7] = 0; e[8] = (xz + wy) * s.z; e[9] = (yz - wx) * s.z; e[10] = (1 - (xx + yy)) * s.z; e[11] = 0; e[12] = p.x; e[13] = p.y; e[14] = p.z; e[15] = 1; return this; }
  multiply() { return this; } premultiply() { return this; } lookAt() { return this; } invert() { return this; } setPosition(x, y, z) { this.elements[12] = x; this.elements[13] = y; this.elements[14] = z; return this; } makeRotationY() { return this.identity(); } makeRotationX() { return this.identity(); } makeRotationZ() { return this.identity(); } decompose() {}
}
export class Color {
  constructor(c = 0xffffff, g, b) { this.r = 1; this.g = 1; this.b = 1; if (g !== undefined) { this.r = c; this.g = g; this.b = b; } else this.set(c); }
  set(c) { if (typeof c === 'number') { this.r = ((c >> 16) & 255) / 255; this.g = ((c >> 8) & 255) / 255; this.b = (c & 255) / 255; } else if (typeof c === 'string') { const m = /^#?([0-9a-f]{6})$/i.exec(c); if (m) return this.set(parseInt(m[1], 16)); } else if (c && c.r !== undefined) this.copy(c); return this; }
  setHex(h) { return this.set(h); } setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; return this; }
  copy(c) { this.r = c.r; this.g = c.g; this.b = c.b; return this; } clone() { return new Color().copy(this); }
  lerp(c, t) { this.r += (c.r - this.r) * t; this.g += (c.g - this.g) * t; this.b += (c.b - this.b) * t; return this; }
  lerpColors(a, b, t) { return this.copy(a).lerp(b, t); }
  multiplyScalar(s) { this.r *= s; this.g *= s; this.b *= s; return this; }
  getHex() { return ((this.r * 255) << 16) | ((this.g * 255) << 8) | (this.b * 255); } getHexString() { return this.getHex().toString(16).padStart(6, '0'); }
  setScalar(v) { this.r = this.g = this.b = v; return this; } multiply(c) { this.r *= c.r; this.g *= c.g; this.b *= c.b; return this; } add(c) { this.r += c.r; this.g += c.g; this.b += c.b; return this; } equals(c) { return this.r === c.r && this.g === c.g && this.b === c.b; } fromArray(a, o = 0) { this.r = a[o]; this.g = a[o + 1]; this.b = a[o + 2]; return this; } toArray(a = [], o = 0) { a[o] = this.r; a[o + 1] = this.g; a[o + 2] = this.b; return a; }
  offsetHSL() { return this; } setHSL() { return this; } getHSL(t) { return t; }
}
export const MathUtils = {
  clamp: (v, a, b) => Math.max(a, Math.min(b, v)), lerp: (a, b, t) => a + (b - a) * t, degToRad: (d) => d * Math.PI / 180, radToDeg: (r) => r * 180 / Math.PI,
  smoothstep: (x, a, b) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); },
  damp: (x, y, l, dt) => MathUtils.lerp(x, y, 1 - Math.exp(-l * dt)), euclideanModulo: (n, m) => ((n % m) + m) % m, generateUUID: () => Math.random().toString(16).slice(2), inverseLerp: (a, b, v) => (v - a) / (b - a),
  mapLinear: (x, a1, a2, b1, b2) => b1 + (x - a1) * (b2 - b1) / (a2 - a1), randFloat: (a, b) => a + Math.random() * (b - a), randFloatSpread: (r) => r * (0.5 - Math.random()),
};
export const DoubleSide = 2, BackSide = 1, FrontSide = 0, AdditiveBlending = 2, PCFSoftShadowMap = 2, ACESFilmicToneMapping = 4, DynamicDrawUsage = 35048;

export class BufferAttribute { constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array ? array.length / itemSize : 0; this.needsUpdate = false; } setXYZ(i, x, y, z) { this.array[i * 3] = x; this.array[i * 3 + 1] = y; this.array[i * 3 + 2] = z; return this; } getX(i) { return this.array[i * this.itemSize]; } getY(i) { return this.array[i * this.itemSize + 1]; } getZ(i) { return this.array[i * this.itemSize + 2]; } setUsage() { return this; } }
export class Float32BufferAttribute extends BufferAttribute { constructor(a, s) { super(a instanceof Float32Array ? a : new Float32Array(a), s); } }
export class InstancedBufferAttribute extends BufferAttribute {}
export class BufferGeometry {
  constructor() { this.attributes = {}; this.index = null; this.type = 'BufferGeometry'; this.boundingSphere = null; this.boundingBox = null; this.groups = []; this.userData = {}; this.drawRange = { start: 0, count: Infinity }; return loose(this); }
  setAttribute(n, a) { this.attributes[n] = a; return this; } getAttribute(n) { return this.attributes[n]; } hasAttribute(n) { return n in this.attributes; } deleteAttribute(n) { delete this.attributes[n]; return this; }
  setIndex(i) { this.index = Array.isArray(i) ? new BufferAttribute(new Uint32Array(i), 1) : i; return this; } getIndex() { return this.index; }
  computeVertexNormals() { return this; } computeBoundingSphere() { this.boundingSphere = { center: new Vector3(), radius: 1000 }; return this; } computeBoundingBox() { return this; }
  setFromPoints(pts) { this.setAttribute('position', new Float32BufferAttribute(pts.flatMap((p) => [p.x, p.y, p.z]), 3)); return this; }
  translate() { return this; } rotateX() { return this; } rotateY() { return this; } rotateZ() { return this; } scale() { return this; } applyMatrix4() { return this; } clone() { return new BufferGeometry(); } copy() { return this; } dispose() {} setDrawRange() { return this; } toNonIndexed() { return this; }
}
const geo = (name) => class extends BufferGeometry { constructor(...a) { super(); this.type = name; this.parameters = a; } };
export const BoxGeometry = geo('BoxGeometry'), SphereGeometry = geo('SphereGeometry'), ConeGeometry = geo('ConeGeometry'), CylinderGeometry = geo('CylinderGeometry'), IcosahedronGeometry = geo('IcosahedronGeometry'),
  TorusGeometry = geo('TorusGeometry'), PlaneGeometry = geo('PlaneGeometry'), RingGeometry = geo('RingGeometry'), CircleGeometry = geo('CircleGeometry'), CapsuleGeometry = geo('CapsuleGeometry'), DodecahedronGeometry = geo('DodecahedronGeometry'), TubeGeometry = geo('TubeGeometry'), OctahedronGeometry = geo('OctahedronGeometry'), TetrahedronGeometry = geo('TetrahedronGeometry');
export class CatmullRomCurve3 { constructor(pts = []) { this.points = pts; } getPoint(t, target = new Vector3()) { const p = this.points; if (!p.length) return target; const i = Math.min(p.length - 1, Math.floor(t * (p.length - 1))); return target.copy(p[i]); } getPoints(n = 8) { return Array.from({ length: n }, (_, i) => this.getPoint(i / Math.max(1, n - 1))); } }

export class Material { constructor(p = {}) { Object.assign(this, { color: new Color(p.color ?? 0xffffff), emissive: new Color(p.emissive ?? 0x000000), emissiveIntensity: 1, opacity: 1, transparent: false, visible: true, side: 0 }, p); if (!(this.color instanceof Color)) this.color = new Color(this.color); if (!(this.emissive instanceof Color)) this.emissive = new Color(this.emissive); this.userData = {}; this.type = 'Material'; return loose(this); } dispose() {} clone() { return new this.constructor(this); } }
export const MeshStandardMaterial = class extends Material {}, MeshBasicMaterial = class extends Material {}, MeshPhongMaterial = class extends Material {}, MeshLambertMaterial = class extends Material {}, SpriteMaterial = class extends Material {}, PointsMaterial = class extends Material {}, LineBasicMaterial = class extends Material {}, ShaderMaterial = class extends Material {};
export class Texture { constructor(image) { this.image = image; this.needsUpdate = false; } dispose() {} }
export class CanvasTexture extends Texture {}

export class Object3D {
  constructor() { this.position = new Vector3(); this.rotation = new Euler(); this.quaternion = new Quaternion(); this.scale = new Vector3(1, 1, 1); this.children = []; this.parent = null; this.visible = true; this.name = ''; this.userData = {}; this.matrix = new Matrix4(); this.matrixWorld = new Matrix4(); this.castShadow = false; this.receiveShadow = false; this.frustumCulled = true; this.renderOrder = 0; this.layers = loose({}); return loose(this); }
  add(...os) { for (const o of os) { if (o.parent && o.parent !== this) o.parent.remove(o); o.parent = this; if (!this.children.includes(o)) this.children.push(o); } return this; }
  remove(...os) { for (const o of os) { const i = this.children.indexOf(o); if (i >= 0) { this.children.splice(i, 1); o.parent = null; } } return this; }
  removeFromParent() { this.parent?.remove(this); return this; } clear() { for (const c of [...this.children]) this.remove(c); return this; }
  traverse(fn) { fn(this); for (const c of [...this.children]) c.traverse?.(fn); } traverseVisible(fn) { if (!this.visible) return; fn(this); for (const c of this.children) c.traverseVisible?.(fn); }
  getObjectByName(n) { let f = null; this.traverse((o) => { if (!f && o.name === n) f = o; }); return f; }
  updateMatrix() {} updateMatrixWorld() {} updateWorldMatrix() {} lookAt() {} rotateX(a) { this.rotation.x += a; } rotateY(a) { this.rotation.y += a; } rotateZ(a) { this.rotation.z += a; }
  getWorldPosition(t = new Vector3()) { t.copy(this.position); let p = this.parent; while (p) { t.add(p.position); p = p.parent; } return t; }
  getWorldDirection(t = new Vector3()) { const y = this.rotation.y, x = this.rotation.x; return t.set(-Math.sin(y) * Math.cos(x), Math.sin(x), -Math.cos(y) * Math.cos(x)); }
  localToWorld(v) { return v; } worldToLocal(v) { return v; } clone() { const o = new this.constructor(); o.position.copy(this.position); return o; }
}
export class Group extends Object3D {}
export class Scene extends Object3D { constructor() { super(); this.fog = null; this.background = null; } }
export class Mesh extends Object3D { constructor(geometry = new BufferGeometry(), material = new MeshBasicMaterial()) { super(); this.geometry = geometry; this.material = material; this.isMesh = true; } }
export class InstancedMesh extends Mesh { constructor(g, m, count) { super(g, m); this.count = count; this.instanceMatrix = new BufferAttribute(new Float32Array(count * 16), 16); this.instanceColor = null; this.isInstancedMesh = true; } setMatrixAt(i, m) { this.instanceMatrix.array.set(m.elements, i * 16); } getMatrixAt(i, m) { m.elements = [...this.instanceMatrix.array.slice(i * 16, i * 16 + 16)]; } setColorAt(i, c) { if (!this.instanceColor) this.instanceColor = new BufferAttribute(new Float32Array(this.count * 3), 3); this.instanceColor.array.set([c.r, c.g, c.b], i * 3); } }
export class Sprite extends Object3D { constructor(material = new SpriteMaterial()) { super(); this.material = material; this.geometry = new BufferGeometry(); this.isSprite = true; } }
export class Points extends Mesh {} export class Line extends Mesh {}
export class Light extends Object3D { constructor(a, b, c) { super(); this.color = new Color(a); this.intensity = b ?? 1; this.shadow = loose({ camera: loose({}), mapSize: new Vector2(), bias: 0 }); this.target = new Object3D(); void c; } }
export class DirectionalLight extends Light {} export class HemisphereLight extends Light {} export class AmbientLight extends Light {} export class PointLight extends Light {}
export class Fog { constructor(c, n, f) { this.color = new Color(c); this.near = n; this.far = f; } }
export class PerspectiveCamera extends Object3D { constructor(fov = 50, aspect = 1, near = 0.1, far = 2000) { super(); this.fov = fov; this.aspect = aspect; this.near = near; this.far = far; this.isCamera = true; } updateProjectionMatrix() {} }
export class WebGLRenderer {
  constructor(opts = {}) { this.domElement = opts.canvas ?? document.createElement('canvas'); this.shadowMap = { enabled: false, type: 0 }; this.info = { render: { calls: 0, triangles: 0 }, memory: { geometries: 0, textures: 0 } }; this.capabilities = { maxTextureSize: 4096 }; return loose(this); }
  setSize(w, h) { this.domElement.width = w; this.domElement.height = h; } setPixelRatio() {} setClearColor() {} render() { this.info.render.calls = 0; } dispose() {} getContext() { return null; } getSize(v) { return v.set(this.domElement.width, this.domElement.height); }
}
export const REVISION = 'shim';
void noopFn;
