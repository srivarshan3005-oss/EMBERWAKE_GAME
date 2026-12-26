import * as THREE from 'three';

/** Shared by every far proxy: colour comes from the vertices, so one material serves all characters. */
const material = new THREE.MeshLambertMaterial({ vertexColors: true });

export interface FarProxy {
  readonly group: THREE.Group;
  /** Left and right leg, pivoting at the hip. */
  readonly legs: readonly [THREE.Mesh, THREE.Mesh];
  dispose(): void;
}

/** Bakes the visible meshes under `root` (minus `skip` subtrees) into one geometry in `root`'s space. */
function bake(root: THREE.Object3D, skip: ReadonlySet<THREE.Object3D>): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const toRoot = root.matrixWorld.clone().invert();
  const visit = (o: THREE.Object3D): void => {
    if (!o.visible || skip.has(o)) return;
    if (o instanceof THREE.Mesh) {
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(toRoot.clone().multiply(o.matrixWorld));
      const color = (o.material as THREE.MeshStandardMaterial).color ?? new THREE.Color(0xffffff);
      const p = g.getAttribute('position');
      const n = g.getAttribute('normal');
      for (let i = 0; i < p.count; i++) {
        positions.push(p.getX(i), p.getY(i), p.getZ(i));
        normals.push(n.getX(i), n.getY(i), n.getZ(i));
        colors.push(color.r, color.g, color.b);
      }
      g.dispose();
    }
    for (const c of o.children) visit(c);
  };
  // The root's own visibility is ignored: the caller may already have hidden the full body.
  for (const c of root.children) visit(c);
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return out;
}

/** A three-draw-call, shadowless stand-in for a distant character: body plus two legs. */
export function buildFarProxy(body: THREE.Object3D, legPivots: readonly [THREE.Object3D, THREE.Object3D]): FarProxy {
  body.updateWorldMatrix(true, true);
  const group = new THREE.Group();
  group.position.copy(body.position);
  group.quaternion.copy(body.quaternion);
  group.scale.copy(body.scale);
  group.add(new THREE.Mesh(bake(body, new Set(legPivots)), material));
  const toBody = body.matrixWorld.clone().invert();
  const legs = legPivots.map((pivot) => {
    const mesh = new THREE.Mesh(bake(pivot, new Set()), material);
    mesh.position.setFromMatrixPosition(toBody.clone().multiply(pivot.matrixWorld));
    group.add(mesh);
    return mesh;
  }) as unknown as [THREE.Mesh, THREE.Mesh];
  return { group, legs, dispose: () => { group.removeFromParent(); for (const c of group.children) (c as THREE.Mesh).geometry.dispose(); } };
}
