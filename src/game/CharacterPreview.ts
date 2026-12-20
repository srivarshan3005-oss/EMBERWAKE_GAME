import * as THREE from 'three';
import { PlayerAvatar } from '@/player/PlayerAvatar';

export type HairStyle = 'short' | 'swept' | 'tied' | 'curly' | 'long';
export type Accessory = 'none' | 'goggles' | 'headband' | 'scarf' | 'respirator' | 'helmet' | 'pauldron' | 'radio';
export type FacePreset = 'classic' | 'round' | 'angular';

export interface CharacterPreview {
  element: HTMLCanvasElement;
  setOutfit(color: number): void;
  setAppearance(skin: number, hair: number): void;
  setHairStyle(style: HairStyle): void;
  setAccessory(accessory: Accessory): void;
  setFacePreset(preset: FacePreset): void;
  setStone(enabled: boolean): void;
  dispose(): void;
}

/** Interactive, asset-free 3D lobby vignette using the same avatar as gameplay. */
export function createCharacterPreview(initial: number): CharacterPreview {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'width:min(320px,42vw);height:360px;max-width:100%;flex:none;touch-action:none;cursor:grab;display:block';
  canvas.setAttribute('aria-label', '3D character preview. Drag to rotate; use the mouse wheel or pinch to zoom.');
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x172b32);
  scene.fog = new THREE.Fog(0x172b32, 7, 17);
  const camera = new THREE.PerspectiveCamera(34, 320 / 360, 0.1, 40);
  let distance = 4.5;
  const aimCamera = (): void => {
    camera.position.set(0, 1.35, distance);
    camera.lookAt(0, 1.0, 0);
  };
  aimCamera();
  const hemi = new THREE.HemisphereLight(0xccecff, 0x3a3025, 1.8);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffdfb0, 2.4);
  key.position.set(3, 6, 4);
  key.castShadow = true;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x76c7d2, 1.2);
  rim.position.set(-4, 3, -3);
  scene.add(rim);

  const stone = new THREE.MeshStandardMaterial({ color: 0x59625d, roughness: 0.94 });
  const moss = new THREE.MeshStandardMaterial({ color: 0x426d53, roughness: 1 });
  const platform = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.58, 0.22, 48), stone);
  platform.position.y = -0.12;
  platform.receiveShadow = true;
  scene.add(platform);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.035, 8, 64), new THREE.MeshStandardMaterial({ color: 0x91a99a, metalness: 0.28, roughness: 0.7 }));
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.005;
  scene.add(ring);

  // Original procedural ruin silhouettes frame the survivor without external assets.
  for (const [x, z, height, width] of [[-2.05, -0.8, 2.4, 0.34], [2.0, -1.1, 1.8, 0.28], [-1.5, -3.1, 1.3, 0.25], [1.55, -3.2, 2.1, 0.3]] as const) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(width, height, width), stone);
    pillar.position.set(x, height / 2 - 0.05, z);
    pillar.rotation.y = x * 0.13;
    pillar.castShadow = true;
    scene.add(pillar);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(width * 1.45, 0.13, width * 1.45), moss);
    cap.position.set(x, height - 0.03, z);
    scene.add(cap);
  }
  for (let i = 0; i < 7; i++) {
    const shrub = new THREE.Mesh(new THREE.IcosahedronGeometry(0.18 + (i % 3) * 0.045, 1), moss);
    const angle = i * Math.PI * 2 / 7;
    shrub.position.set(Math.cos(angle) * 1.48, 0.12, Math.sin(angle) * 1.48);
    shrub.scale.y = 0.7 + (i % 2) * 0.35;
    scene.add(shrub);
  }

  let outfit = initial;
  let look: [number, number] = [0xb98262, 0x211d1a];
  const avatar = new PlayerAvatar();
  const originalMaterials = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  avatar.group.traverse((object) => {
    if (object instanceof THREE.Mesh) originalMaterials.set(object, object.material);
  });
  const stoneMaterial = new THREE.MeshStandardMaterial({ color: 0x8d8f8a, roughness: 0.96, metalness: 0 });
  const setStone = (enabled: boolean): void => {
    avatar.group.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const original = originalMaterials.get(object);
      if (enabled) object.material = stoneMaterial;
      else if (original) object.material = original;
    });
  };
  avatar.setOutfitColor(outfit);
  avatar.setAppearance(...look);
  scene.add(avatar.group);
  let turn = Math.PI;
  let last = 0;
  let raf = 0;
  let disposed = false;
  let renderer: THREE.WebGLRenderer | null = null;
  let resizeObserver: ResizeObserver | null = null;
  const resize = (): void => {
    if (!renderer || disposed) return;
    const width = Math.max(1, canvas.clientWidth || 320);
    const height = Math.max(1, canvas.clientHeight || 360);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  const onPointerDown = (event: PointerEvent): void => {
    canvas.setPointerCapture(event.pointerId);
    canvas.style.cursor = 'grabbing';
  };
  const onPointerMove = (event: PointerEvent): void => {
    if (canvas.hasPointerCapture(event.pointerId)) turn += event.movementX * 0.012;
  };
  const onPointerEnd = (): void => { canvas.style.cursor = 'grab'; };
  const onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    distance = THREE.MathUtils.clamp(distance + Math.sign(event.deltaY) * 0.25, 3.1, 6.2);
    aimCamera();
  };
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerEnd);
  canvas.addEventListener('pointercancel', onPointerEnd);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  const frame = (time: number): void => {
    if (disposed || !canvas.isConnected) return;
    raf = requestAnimationFrame(frame);
    if (canvas.offsetParent === null) return;
    if (!renderer) {
      try {
        renderer = new THREE.WebGLRenderer({ canvas, alpha: false, antialias: true, powerPreference: 'low-power' });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        resize();
        resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
        resizeObserver?.observe(canvas);
      } catch { return; }
    }
    avatar.animate(Math.min(0.05, (time - last) / 1000), 0, true);
    last = time;
    avatar.group.rotation.y = turn;
    renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(frame);

  return {
    element: canvas,
    setAppearance: (skin, hair) => { look = [skin, hair]; avatar.setAppearance(skin, hair); },
    setHairStyle: (style) => avatar.setHairStyle(style),
    setAccessory: (accessory) => avatar.setAccessory(accessory),
    setFacePreset: (preset) => avatar.setFacePreset(preset),
    setStone,
    setOutfit: (color) => { outfit = color; avatar.setOutfitColor(color); },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(raf);
      resizeObserver?.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerEnd);
      canvas.removeEventListener('pointercancel', onPointerEnd);
      canvas.removeEventListener('wheel', onWheel);
      renderer?.dispose();
      avatar.dispose();
      stoneMaterial.dispose();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach((material) => material.dispose());
        }
      });
      canvas.remove();
    },
  };
}
