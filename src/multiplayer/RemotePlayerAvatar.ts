import * as THREE from 'three';
import { PlayerAvatar } from '@/player/PlayerAvatar';
import type { RemoteSnapshot } from './DuoProtocol';

/** Visual-only peer representation. It never owns or mutates the local player controller. */
export class RemotePlayerAvatar {
  readonly group = new THREE.Group();
  private readonly avatar = new PlayerAvatar();
  private readonly label: THREE.Sprite;
  private readonly labelTexture: THREE.CanvasTexture;
  private target: RemoteSnapshot | null = null;
  private currentSpeed = 0;

  constructor(name: string, outfitColor: number) {
    this.group.name = 'emberwake-remote-duo-player';
    this.avatar.setOutfitColor(outfitColor);
    this.group.add(this.avatar.group);
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const context = canvas.getContext('2d');
    if (context) {
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = 'rgba(8,12,16,.72)';
      roundRect(context, 10, 18, 492, 92, 24);
      context.fill();
      context.strokeStyle = 'rgba(232,166,112,.9)';
      context.lineWidth = 4;
      roundRect(context, 10, 18, 492, 92, 24);
      context.stroke();
      context.fillStyle = '#fff1df';
      context.font = '700 42px system-ui, sans-serif';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(name.slice(0, 18), 256, 64, 450);
    }
    this.labelTexture = new THREE.CanvasTexture(canvas);
    this.label = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.labelTexture, transparent: true, depthWrite: false }));
    this.label.position.set(0, 2.45, 0);
    this.label.scale.set(2.05, 0.52, 1);
    this.group.add(this.label);
    this.group.visible = false;
  }

  setSnapshot(snapshot: RemoteSnapshot): void {
    if (!this.target) this.group.position.set(snapshot.x, snapshot.y, snapshot.z);
    if (snapshot.expression) this.avatar.setExpression(snapshot.expression);
    this.target = snapshot;
  }

  update(dt: number): void {
    const target = this.target;
    if (!target) return;
    const alpha = 1 - Math.exp(-Math.max(0, dt) * 13);
    this.group.position.x = THREE.MathUtils.lerp(this.group.position.x, target.x, alpha);
    this.group.position.y = THREE.MathUtils.lerp(this.group.position.y, target.y, alpha);
    this.group.position.z = THREE.MathUtils.lerp(this.group.position.z, target.z, alpha);
    const yawDelta = Math.atan2(Math.sin(target.yaw - this.group.rotation.y), Math.cos(target.yaw - this.group.rotation.y));
    this.group.rotation.y += yawDelta * alpha;
    this.currentSpeed = THREE.MathUtils.lerp(this.currentSpeed, target.speed, alpha);
    this.avatar.animate(dt, this.currentSpeed, target.grounded, target.crouched);
  }

  dispose(): void {
    this.avatar.dispose();
    this.group.removeFromParent();
    this.labelTexture.dispose();
    (this.label.material as THREE.Material).dispose();
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
