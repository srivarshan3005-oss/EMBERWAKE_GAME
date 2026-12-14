import * as THREE from 'three';
import type { ISceneManager, SceneRootOptions, SceneScope } from '@/shared/contracts/engine';
import type { FlowState } from '@/shared/contracts/flow';
import { disposeObject3D, ResourceScope } from './Disposal';
import type { Logger } from './Logger';
import { silentLogger } from './Logger';

interface Root {
  group: THREE.Group;
  scope: SceneScope;
  visibleIn: readonly FlowState[] | undefined;
  resources: ResourceScope;
}

/**
 * Scene-graph ownership: every system gets a named root group instead of dropping meshes straight into the
 * shared scene, so session/match objects can be removed *and freed* in one call, and flow-specific objects
 * (e.g. lobby props, match-only markers) are only drawn in the states they belong to.
 */
export class SceneManager implements ISceneManager {
  private readonly roots = new Map<string, Root>();
  private state: FlowState = 'boot';

  constructor(
    private readonly scene: THREE.Scene,
    private readonly log: Logger = silentLogger,
  ) {}

  get rootCount(): number {
    return this.roots.size;
  }

  createRoot(owner: string, options: SceneRootOptions = {}): THREE.Group {
    const existing = this.roots.get(owner);
    if (existing) {
      existing.scope = options.scope ?? existing.scope;
      existing.visibleIn = options.visibleIn ?? existing.visibleIn;
      this.applyVisibility(existing);
      return existing.group;
    }
    const group = new THREE.Group();
    group.name = `root:${owner}`;
    const root: Root = { group, scope: options.scope ?? 'persistent', visibleIn: options.visibleIn, resources: new ResourceScope() };
    this.roots.set(owner, root);
    this.scene.add(group);
    this.applyVisibility(root);
    return group;
  }

  getRoot(owner: string): THREE.Group | undefined {
    return this.roots.get(owner)?.group;
  }

  track<T extends { dispose(): void }>(owner: string, resource: T): T {
    const root = this.roots.get(owner);
    if (!root) {
      resource.dispose();
      throw new Error(`Cannot track a resource for unknown scene root "${owner}"`);
    }
    return root.resources.track(resource);
  }

  disposeRoot(owner: string): boolean {
    const root = this.roots.get(owner);
    if (!root) return false;
    this.roots.delete(owner);
    disposeObject3D(root.group);
    root.resources.dispose((error) => this.log.warn(`scene root "${owner}" resource disposal failed`, error));
    return true;
  }

  disposeScope(scope: SceneScope): number {
    let disposed = 0;
    for (const [owner, root] of [...this.roots]) {
      if (root.scope === scope && this.disposeRoot(owner)) disposed++;
    }
    return disposed;
  }

  disposeAll(): void {
    for (const owner of [...this.roots.keys()]) this.disposeRoot(owner);
  }

  /** Called by the flow whenever its state changes. */
  setFlowState(state: FlowState): void {
    this.state = state;
    for (const root of this.roots.values()) this.applyVisibility(root);
  }

  private applyVisibility(root: Root): void {
    root.group.visible = !root.visibleIn || root.visibleIn.includes(this.state);
  }
}
