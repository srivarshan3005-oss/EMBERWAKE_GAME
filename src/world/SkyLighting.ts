import * as THREE from 'three';
import { lerp } from '@/core/math';
import { NEUTRAL_ATMOSPHERE, type AtmosphereState } from './RegionAtmosphere';
import type { WorldClock } from './WorldClock';
import type { Vec3 } from '@/shared/types';

const DAY = new THREE.Color(0x8cc6e6);
const NIGHT = new THREE.Color(0x030915);
const TWILIGHT = new THREE.Color(0xe58b66);
const TOP_NIGHT = new THREE.Color(0x061020);
const TOP_DAY = new THREE.Color(0x2e76aa);
const TOP_TWILIGHT = new THREE.Color(0x4c3d67);
const HORIZON_NIGHT = new THREE.Color(0x111d2b);
const HORIZON_DAY = new THREE.Color(0xc5d9d6);
const HORIZON_TWILIGHT = new THREE.Color(0xf0a077);
const LOWER_NIGHT = new THREE.Color(0x09131b);
const LOWER_DAY = new THREE.Color(0x788c85);
const LOWER_TWILIGHT = new THREE.Color(0x76534e);
const CLOUD_DAY = new THREE.Color(0xe8ecea);

/** Atmospheric sky dome, cloud bank, sun/moon, stars and light rig driven by the world clock. */
export class SkyLighting {
  readonly sunLight: THREE.DirectionalLight;
  /** Cool, shadowless moonlight so nights are readable instead of pitch black. */
  readonly moonLight: THREE.DirectionalLight;
  private readonly hemi: THREE.HemisphereLight;
  private readonly skyGroup = new THREE.Group();
  private readonly sunMesh: THREE.Mesh;
  private readonly moonMesh: THREE.Mesh;
  private readonly stars: THREE.Points;
  private readonly skyDome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly clouds: THREE.InstancedMesh;
  private readonly sky = new THREE.Color();
  private readonly dir = new THREE.Vector3();
  private readonly radius: number;
  private readonly top = new THREE.Color();
  private readonly horizon = new THREE.Color();
  private readonly lower = new THREE.Color();
  private readonly tint = new THREE.Color();
  private readonly shadowRight = new THREE.Vector3();
  private readonly shadowUp = new THREE.Vector3();
  private readonly shadowFocus = new THREE.Vector3();
  private atmosphere: AtmosphereState = { ...NEUTRAL_ATMOSPHERE };
  private indoor = 0;

  setShadows(on: boolean): void { this.sunLight.castShadow = on; }

  /** Region air tint / fog thickness (blended by the caller across region borders). */
  setAtmosphere(state: Readonly<AtmosphereState>): void {
    this.atmosphere = { ...state };
  }

  /** 0 = open air, 1 = deep inside a cave: dims sun, sky light and moonlight. */
  setIndoor(amount: number): void {
    this.indoor = Math.max(0, Math.min(1, amount));
  }

  constructor(private readonly scene: THREE.Scene, far: number, shadows: boolean) {
    this.radius = far * 0.85;
    scene.fog = new THREE.Fog(0x88c4f2, far * 0.4, far * 0.95);
    this.hemi = new THREE.HemisphereLight(0xcfe8ff, 0x3a3a2a, 0.9);
    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 1.1);
    this.sunLight.castShadow = shadows;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    const shadowCamera = this.sunLight.shadow.camera;
    shadowCamera.left = -70; shadowCamera.right = 70; shadowCamera.top = 70; shadowCamera.bottom = -70; shadowCamera.near = 10; shadowCamera.far = 600;
    this.sunLight.shadow.bias = -0.0005;
    this.moonLight = new THREE.DirectionalLight(0x8aa6ff, 0);
    this.moonLight.castShadow = false;
    scene.add(this.hemi, this.sunLight, this.sunLight.target, this.moonLight, this.moonLight.target);

    this.skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(Math.max(180, this.radius * 0.96), 40, 24),
      new THREE.ShaderMaterial({
        uniforms: {
          topColor: { value: new THREE.Color(0x356d9b) },
          horizonColor: { value: new THREE.Color(0xbfd0cc) },
          lowerColor: { value: new THREE.Color(0x71827d) },
        },
        vertexShader: `
          varying vec3 vSkyDirection;
          void main() {
            vSkyDirection = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 topColor;
          uniform vec3 horizonColor;
          uniform vec3 lowerColor;
          varying vec3 vSkyDirection;
          void main() {
            float h = normalize(vSkyDirection).y;
            float upper = smoothstep(-0.06, 0.72, h);
            float lower = 1.0 - smoothstep(-0.28, 0.015, h);
            vec3 color = mix(horizonColor, topColor, upper);
            color = mix(color, lowerColor, lower * 0.72);
            gl_FragColor = vec4(color, 1.0);
          }
        `,
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
      }),
    );
    this.skyDome.frustumCulled = false;
    this.skyDome.renderOrder = -10000;
    scene.add(this.skyDome);

    const orb = (color: number, r: number): THREE.Mesh => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), new THREE.MeshBasicMaterial({ color, fog: false }));
      m.frustumCulled = false;
      return m;
    };
    this.sunMesh = orb(0xfff0c0, this.radius * 0.035);
    this.moonMesh = orb(0xdfe8ff, this.radius * 0.025);

    const starPos = new Float32Array(900 * 3);
    // Seeded (not Math.random) so the night sky is identical on every load and in tests.
    let starSeed = 0x57a25;
    const starRand = (): number => { starSeed = (Math.imul(starSeed, 1664525) + 1013904223) >>> 0; return starSeed / 4294967296; };
    for (let i = 0; i < 900; i++) {
      const u = starRand() * 2 - 1;
      const t = starRand() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      starPos[i * 3] = Math.cos(t) * r * this.radius;
      starPos[i * 3 + 1] = Math.abs(u) * this.radius;
      starPos[i * 3 + 2] = Math.sin(t) * r * this.radius;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, fog: false, depthWrite: false }));
    this.stars.frustumCulled = false;

    // A single instanced draw call creates a broken, soft cloud bank on the horizon.
    const cloudGeo = new THREE.SphereGeometry(1, 10, 7);
    const cloudMat = new THREE.MeshBasicMaterial({ color: 0xd8e1df, transparent: true, opacity: 0.16, fog: false, depthWrite: false });
    this.clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, 44);
    this.clouds.frustumCulled = false;
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const euler = new THREE.Euler();
    const cloudTint = new THREE.Color();
    for (let i = 0; i < 44; i++) {
      const a = (i / 44) * Math.PI * 2;
      const r = this.radius * (0.68 + starRand() * 0.2);
      pos.set(Math.cos(a) * r, this.radius * (0.22 + starRand() * 0.12), Math.sin(a) * r);
      euler.set(0, a, (starRand() - 0.5) * 0.08);
      quat.setFromEuler(euler);
      scale.set(18 + starRand() * 23, 5 + starRand() * 6, 12 + starRand() * 22);
      matrix.compose(pos, quat, scale);
      this.clouds.setMatrixAt(i, matrix);
      cloudTint.setHSL(0.52 + starRand() * 0.08, 0.12, 0.73 + starRand() * 0.15);
      this.clouds.setColorAt(i, cloudTint);
    }
    this.clouds.instanceMatrix.needsUpdate = true;
    if (this.clouds.instanceColor) this.clouds.instanceColor.needsUpdate = true;

    this.skyGroup.add(this.sunMesh, this.moonMesh, this.stars, this.clouds);
    scene.add(this.skyGroup);
  }

  update(clock: WorldClock, focus: Vec3, cameraPos: THREE.Vector3): void {
    const light = clock.daylight;
    const elev = clock.sunElevation;
    const a = ((clock.hour - 6) / 12) * Math.PI;
    this.dir.set(Math.cos(a) * 0.8, Math.sin(a), 0.5).normalize();
    const atmo = this.atmosphere;
    const dim = 1 - this.indoor;

    const twilight = Math.exp(-((elev / 0.22) ** 2)) * 0.65;
    this.sky.copy(NIGHT).lerp(DAY, light).lerp(TWILIGHT, twilight);
    this.top.copy(TOP_NIGHT).lerp(TOP_DAY, light).lerp(TOP_TWILIGHT, twilight);
    this.horizon.copy(HORIZON_NIGHT).lerp(HORIZON_DAY, light).lerp(HORIZON_TWILIGHT, twilight);
    this.lower.copy(LOWER_NIGHT).lerp(LOWER_DAY, light).lerp(LOWER_TWILIGHT, twilight);
    // Region air: the same tint is applied to sky, horizon and fog so the horizon never shows a seam.
    if (atmo.tintMix > 0.001) {
      // Tint is scaled by daylight so night stays dark; twilight keeps most of its warm colour.
      const m = atmo.tintMix * (0.15 + 0.85 * light) * (1 - 0.5 * twilight);
      this.tint.setRGB(atmo.r, atmo.g, atmo.b);
      this.sky.lerp(this.tint.multiplyScalar(0.4 + 0.6 * light), m);
      this.horizon.lerp(this.tint, m);
      this.lower.lerp(this.tint, m * 0.5);
      this.top.lerp(this.tint, m * 0.25);
    }
    this.scene.background = this.sky;
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(this.sky);
    fog.near = this.radius * 0.55 * atmo.fogScale;
    fog.far = this.radius * 1.08 * atmo.fogScale;

    const uniforms = this.skyDome.material.uniforms;
    (uniforms.topColor!.value as THREE.Color).copy(this.top);
    (uniforms.horizonColor!.value as THREE.Color).copy(this.horizon);
    (uniforms.lowerColor!.value as THREE.Color).copy(this.lower);

    // Shadow stabilisation: snap the light's focus to whole shadow-map texels in light space, otherwise the
    // shadows crawl and shimmer as the player moves.
    this.shadowFocus.set(focus.x, focus.y, focus.z);
    const cam = this.sunLight.shadow.camera;
    const texel = (cam.right - cam.left) / this.sunLight.shadow.mapSize.x;
    this.shadowUp.set(0, 1, 0);
    this.shadowRight.crossVectors(this.shadowUp, this.dir).normalize(); // dir points toward the sun
    this.shadowUp.crossVectors(this.dir, this.shadowRight).normalize();
    const sr = this.shadowFocus.dot(this.shadowRight);
    const su = this.shadowFocus.dot(this.shadowUp);
    this.shadowFocus
      .addScaledVector(this.shadowRight, Math.round(sr / texel) * texel - sr)
      .addScaledVector(this.shadowUp, Math.round(su / texel) * texel - su);

    this.sunLight.position.set(this.shadowFocus.x + this.dir.x * 250, this.shadowFocus.y + this.dir.y * 250, this.shadowFocus.z + this.dir.z * 250);
    this.sunLight.target.position.copy(this.shadowFocus);
    this.sunLight.intensity = lerp(0, 1.15, light) * atmo.sunScale * dim;
    this.sunLight.color.setRGB(1, lerp(0.7, 0.95, light), lerp(0.5, 0.88, light));
    this.hemi.intensity = lerp(0.28, 0.95, light) * (0.25 + 0.75 * dim);

    // Moonlight: opposite the sun, only when the sun is down, cool and soft.
    const night = 1 - light;
    this.moonLight.position.set(focus.x - this.dir.x * 250, focus.y + Math.max(-this.dir.y, 0.1) * 250, focus.z - this.dir.z * 250);
    this.moonLight.target.position.set(focus.x, focus.y, focus.z);
    this.moonLight.intensity = 0.3 * night * night * dim;

    this.skyGroup.position.copy(cameraPos);
    this.skyDome.position.copy(cameraPos);
    this.sunMesh.position.copy(this.dir).multiplyScalar(this.radius * 0.9);
    this.moonMesh.position.copy(this.dir).multiplyScalar(-this.radius * 0.9);
    this.sunMesh.visible = elev > -0.15;
    this.moonMesh.visible = elev < 0.15;
    (this.stars.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - light * 1.4);
    const cloudMaterial = this.clouds.material as THREE.MeshBasicMaterial;
    cloudMaterial.opacity = 0.07 + light * 0.13;
    cloudMaterial.color.copy(this.horizon).lerp(CLOUD_DAY, light * 0.55);
  }

  dispose(): void {
    this.skyGroup.removeFromParent();
    for (const o of [this.sunMesh, this.moonMesh]) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
    this.stars.geometry.dispose();
    (this.stars.material as THREE.Material).dispose();
    this.clouds.geometry.dispose();
    (this.clouds.material as THREE.Material).dispose();
    this.skyDome.geometry.dispose();
    this.skyDome.material.dispose();
    this.skyDome.removeFromParent();
    this.hemi.removeFromParent();
    this.sunLight.removeFromParent();
    this.sunLight.target.removeFromParent();
    this.moonLight.removeFromParent();
    this.moonLight.target.removeFromParent();
  }
}
