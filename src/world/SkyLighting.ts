import * as THREE from 'three';
import { lerp } from '@/core/math';
import type { WorldClock } from './WorldClock';
import type { Vec3 } from '@/shared/types';

const DAY = new THREE.Color(0x8cc6e6);
const NIGHT = new THREE.Color(0x030915);
const TWILIGHT = new THREE.Color(0xe58b66);

/** Atmospheric sky dome, cloud bank, sun/moon, stars and light rig driven by the world clock. */
export class SkyLighting {
  readonly sunLight: THREE.DirectionalLight;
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

  setShadows(on: boolean): void { this.sunLight.castShadow = on; }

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
    scene.add(this.hemi, this.sunLight, this.sunLight.target);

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
    for (let i = 0; i < 900; i++) {
      const u = Math.random() * 2 - 1;
      const t = Math.random() * Math.PI * 2;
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
      const r = this.radius * (0.68 + Math.random() * 0.2);
      pos.set(Math.cos(a) * r, this.radius * (0.22 + Math.random() * 0.12), Math.sin(a) * r);
      euler.set(0, a, (Math.random() - 0.5) * 0.08);
      quat.setFromEuler(euler);
      scale.set(18 + Math.random() * 23, 5 + Math.random() * 6, 12 + Math.random() * 22);
      matrix.compose(pos, quat, scale);
      this.clouds.setMatrixAt(i, matrix);
      cloudTint.setHSL(0.52 + Math.random() * 0.08, 0.12, 0.73 + Math.random() * 0.15);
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

    const twilight = Math.exp(-((elev / 0.22) ** 2)) * 0.65;
    this.sky.copy(NIGHT).lerp(DAY, light).lerp(TWILIGHT, twilight);
    this.scene.background = this.sky;
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(this.sky);
    fog.near = this.radius * 0.55;
    fog.far = this.radius * 1.08;

    this.top.set(0x061020).lerp(new THREE.Color(0x2e76aa), light).lerp(new THREE.Color(0x4c3d67), twilight);
    this.horizon.set(0x111d2b).lerp(new THREE.Color(0xc5d9d6), light).lerp(new THREE.Color(0xf0a077), twilight);
    this.lower.set(0x09131b).lerp(new THREE.Color(0x788c85), light).lerp(new THREE.Color(0x76534e), twilight);
    const uniforms = this.skyDome.material.uniforms;
    (uniforms.topColor!.value as THREE.Color).copy(this.top);
    (uniforms.horizonColor!.value as THREE.Color).copy(this.horizon);
    (uniforms.lowerColor!.value as THREE.Color).copy(this.lower);

    this.sunLight.position.set(focus.x + this.dir.x * 250, focus.y + Math.max(this.dir.y, 0.05) * 250, focus.z + this.dir.z * 250);
    this.sunLight.target.position.set(focus.x, focus.y, focus.z);
    this.sunLight.intensity = lerp(0, 1.15, light);
    this.sunLight.color.setRGB(1, lerp(0.7, 0.95, light), lerp(0.5, 0.88, light));
    this.hemi.intensity = lerp(0.28, 0.95, light);

    this.skyGroup.position.copy(cameraPos);
    this.skyDome.position.copy(cameraPos);
    this.sunMesh.position.copy(this.dir).multiplyScalar(this.radius * 0.9);
    this.moonMesh.position.copy(this.dir).multiplyScalar(-this.radius * 0.9);
    this.sunMesh.visible = elev > -0.15;
    this.moonMesh.visible = elev < 0.15;
    (this.stars.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - light * 1.4);
    const cloudMaterial = this.clouds.material as THREE.MeshBasicMaterial;
    cloudMaterial.opacity = 0.07 + light * 0.13;
    cloudMaterial.color.copy(this.horizon).lerp(new THREE.Color(0xe8ecea), light * 0.55);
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
  }
}
