import * as THREE from 'three';
import type { MarkerWire } from '../DuoProtocol';
import { MARKER_COLOR, MARKER_GLYPH, MARKER_LABEL, type MarkerStore } from './MarkerStore';

export { MARKER_COLOR, MARKER_GLYPH, MARKER_LABEL, MAX_MARKERS_PER_OWNER, MarkerStore, isMarkerKind } from './MarkerStore';

/** Draws markers as a pole + billboard label in the world so teammates can find shared discoveries. */
export class MarkerRenderer {
  private readonly group = new THREE.Group();
  private readonly nodes = new Map<string, { root: THREE.Group; sprite: THREE.Sprite; key: string; born: number }>();

  constructor(private readonly scene: THREE.Scene, private readonly store: MarkerStore) {
    this.group.name = 'emberwake-coop-markers';
    scene.add(this.group);
    store.onChange = () => this.sync();
  }

  private makeSprite(m: MarkerWire): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 384; canvas.height = 128;
    const c = canvas.getContext('2d');
    if (c) {
      const color = MARKER_COLOR[m.kind];
      c.fillStyle = 'rgba(8,12,16,.82)';
      c.beginPath(); c.roundRect(8, 16, 368, 96, 22); c.fill();
      c.strokeStyle = color; c.lineWidth = 5;
      c.beginPath(); c.roundRect(8, 16, 368, 96, 22); c.stroke();
      c.fillStyle = color; c.font = '700 54px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(MARKER_GLYPH[m.kind], 58, 66);
      c.fillStyle = '#f4f1e8'; c.font = '700 30px system-ui,sans-serif'; c.textAlign = 'left';
      c.fillText((m.label || MARKER_LABEL[m.kind]).slice(0, 18), 100, 50, 260);
      c.fillStyle = 'rgba(244,241,232,.62)'; c.font = '600 22px system-ui,sans-serif';
      c.fillText(m.ownerName.slice(0, 18), 100, 86, 260);
    }
    const tex = new THREE.CanvasTexture(canvas);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
    sprite.scale.set(3.2, 1.07, 1);
    sprite.position.y = 4.2;
    sprite.renderOrder = 20;
    return sprite;
  }

  private sync(): void {
    const present = new Set<string>();
    for (const m of this.store.list()) {
      present.add(m.id);
      const key = `${m.kind}|${m.label}|${m.ownerName}`;
      const node = this.nodes.get(m.id);
      if (node && node.key === key) { node.root.position.set(m.x, m.y, m.z); continue; }
      if (node) this.dispose(m.id);
      const root = new THREE.Group();
      root.position.set(m.x, m.y, m.z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 4, 6), new THREE.MeshBasicMaterial({ color: MARKER_COLOR[m.kind], transparent: true, opacity: 0.8 }));
      pole.position.y = 2;
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.7, 24), new THREE.MeshBasicMaterial({ color: MARKER_COLOR[m.kind], side: THREE.DoubleSide, transparent: true, opacity: 0.8 }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06;
      const sprite = this.makeSprite(m);
      root.add(pole, ring, sprite);
      this.group.add(root);
      this.nodes.set(m.id, { root, sprite, key, born: performance.now() });
    }
    for (const id of [...this.nodes.keys()]) if (!present.has(id)) this.dispose(id);
  }

  /** Gentle pulse + keep labels readable at distance. */
  update(cameraPosition: THREE.Vector3, time: number): void {
    for (const n of this.nodes.values()) {
      const d = n.root.position.distanceTo(cameraPosition);
      const s = THREE.MathUtils.clamp(d / 22, 0.8, 3.2);
      n.sprite.scale.set(3.2 * s, 1.07 * s, 1);
      n.sprite.position.y = 4.2 + Math.sin(time * 2 + n.born) * 0.12;
    }
  }

  private dispose(id: string): void {
    const n = this.nodes.get(id);
    if (!n) return;
    this.group.remove(n.root);
    n.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose?.();
      const mat = mesh.material as THREE.Material | THREE.SpriteMaterial | undefined;
      if (mat && 'map' in mat) (mat as THREE.SpriteMaterial).map?.dispose();
      mat?.dispose?.();
    });
    this.nodes.delete(id);
  }

  destroy(): void {
    for (const id of [...this.nodes.keys()]) this.dispose(id);
    this.scene.remove(this.group);
    this.store.onChange = null;
  }
}
