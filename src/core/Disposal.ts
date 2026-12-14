import * as THREE from 'three';

export interface DisposalCounts {
  geometries: number;
  materials: number;
  textures: number;
}

function disposeTexturesOf(record: object, counts: DisposalCounts, seen: Set<unknown>): void {
  for (const value of Object.values(record)) {
    if (value instanceof THREE.Texture) {
      if (!seen.has(value)) {
        seen.add(value);
        value.dispose();
        counts.textures++;
      }
    } else if (value && typeof value === 'object' && 'value' in value) {
      // ShaderMaterial uniforms: { value: Texture }
      const uniformValue = (value as { value: unknown }).value;
      if (uniformValue instanceof THREE.Texture && !seen.has(uniformValue)) {
        seen.add(uniformValue);
        uniformValue.dispose();
        counts.textures++;
      }
    }
  }
}

function disposeMaterial(material: THREE.Material, counts: DisposalCounts, seen: Set<unknown>): void {
  if (seen.has(material)) return;
  seen.add(material);
  disposeTexturesOf(material as unknown as object, counts, seen);
  const uniforms = (material as THREE.ShaderMaterial).uniforms;
  if (uniforms) disposeTexturesOf(uniforms, counts, seen);
  material.dispose();
  counts.materials++;
}

/**
 * Releases the GPU resources (geometries, materials, textures, skeletons, instance buffers) beneath `root`
 * and detaches it from its parent. Safe to call twice. Three.js re-uploads any shared resource that is still
 * used elsewhere the next time it is rendered, so over-disposal can only cost a re-upload, never a crash.
 */
export function disposeObject3D(root: THREE.Object3D, options: { detach?: boolean } = {}): DisposalCounts {
  const counts: DisposalCounts = { geometries: 0, materials: 0, textures: 0 };
  const seen = new Set<unknown>();
  root.traverse((node) => {
    const renderable = node as THREE.Mesh;
    const geometry = renderable.geometry as THREE.BufferGeometry | undefined;
    if (geometry && !seen.has(geometry)) {
      seen.add(geometry);
      geometry.dispose();
      counts.geometries++;
    }
    const material = renderable.material as THREE.Material | THREE.Material[] | undefined;
    if (material) {
      for (const m of Array.isArray(material) ? material : [material]) disposeMaterial(m, counts, seen);
    }
    const skinned = node as THREE.SkinnedMesh;
    if (skinned.isSkinnedMesh) skinned.skeleton?.dispose();
    const instanced = node as THREE.InstancedMesh;
    if (instanced.isInstancedMesh) instanced.dispose();
    const light = node as THREE.Light;
    if (light.isLight) (light as THREE.DirectionalLight).shadow?.dispose();
  });
  if (options.detach !== false) root.removeFromParent();
  return counts;
}

/** Collects disposables for one owner (a match, a panel, a loaded model) and frees them together. */
export class ResourceScope {
  private readonly resources = new Set<{ dispose(): void }>();
  private disposedFlag = false;

  get size(): number {
    return this.resources.size;
  }

  get disposed(): boolean {
    return this.disposedFlag;
  }

  track<T extends { dispose(): void }>(resource: T): T {
    if (this.disposedFlag) {
      resource.dispose(); // never leak into a scope that is already gone
      return resource;
    }
    this.resources.add(resource);
    return resource;
  }

  dispose(onError?: (error: unknown) => void): void {
    for (const resource of this.resources) {
      try {
        resource.dispose();
      } catch (error) {
        onError?.(error);
      }
    }
    this.resources.clear();
    this.disposedFlag = true;
  }
}
