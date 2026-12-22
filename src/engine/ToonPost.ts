import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';

/**
 * Original anime-inspired "cel" look: flat colour bands, ink outlines and a saturation lift.
 * It is a generic screen-space style applied to the existing procedural world. It uses no
 * third-party art, characters or models.
 */
export type VisualStyle = 'auto' | 'anime' | 'realistic';

/**
 * Which look is active. A `?style=` URL parameter always wins (classic/realistic = plain, anime = cel);
 * otherwise the saved Settings choice applies, and 'auto' keeps the original rule (cel on Medium and High).
 */
export function resolveToonEnabled(search: string, quality: 'low' | 'medium' | 'high', style: VisualStyle = 'auto'): boolean {
  const requested = new URLSearchParams(search).get('style');
  if (requested === 'classic' || requested === 'realistic') return false;
  if (requested === 'anime') return true;
  if (style === 'anime') return true;
  if (style === 'realistic') return false;
  return quality !== 'low';
}

/** Ambient occlusion is an opt-in extra that only runs on the High tier (which includes Ultra and Cinematic). */
export function resolveAoEnabled(requested: boolean, quality: 'low' | 'medium' | 'high'): boolean {
  return requested && quality === 'high';
}

/**
 * Resolution factor for the ambient-occlusion buffers (1 = same as the frame). The frame size already follows the render
 * scale, so AO scales with it. Above 1440 px tall (a 4K target) AO drops to half resolution unless Ultra/Cinematic was chosen.
 */
export function aoResolutionScale(bufferHeight: number, fullResolution: boolean): number {
  return bufferHeight > 1440 && !fullResolution ? 0.5 : 1;
}

export interface PostFlags { toon: boolean; ao: boolean }

const ToonShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    texel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
    bands: { value: 5.0 },
    bandMix: { value: 0.7 },
    edgeStrength: { value: 0.85 },
    saturation: { value: 1.28 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 texel;
    uniform float bands;
    uniform float bandMix;
    uniform float edgeStrength;
    uniform float saturation;
    varying vec2 vUv;
    float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = luma(c);
      // Soft cel banding: pull luminance toward the nearest band, keep hue.
      float banded = floor(l * bands + 0.5) / bands;
      c *= mix(1.0, banded / max(l, 0.001), bandMix);
      // Colour lift
      c = mix(vec3(luma(c)), c, saturation);
      // Sobel ink outline on the original luminance
      float tl = luma(texture2D(tDiffuse, vUv + texel * vec2(-1.0,  1.0)).rgb);
      float t  = luma(texture2D(tDiffuse, vUv + texel * vec2( 0.0,  1.0)).rgb);
      float tr = luma(texture2D(tDiffuse, vUv + texel * vec2( 1.0,  1.0)).rgb);
      float lf = luma(texture2D(tDiffuse, vUv + texel * vec2(-1.0,  0.0)).rgb);
      float rt = luma(texture2D(tDiffuse, vUv + texel * vec2( 1.0,  0.0)).rgb);
      float bl = luma(texture2D(tDiffuse, vUv + texel * vec2(-1.0, -1.0)).rgb);
      float b  = luma(texture2D(tDiffuse, vUv + texel * vec2( 0.0, -1.0)).rgb);
      float br = luma(texture2D(tDiffuse, vUv + texel * vec2( 1.0, -1.0)).rgb);
      float gx = -tl - 2.0 * lf - bl + tr + 2.0 * rt + br;
      float gy = -tl - 2.0 * t - tr + bl + 2.0 * b + br;
      float edge = smoothstep(0.16, 0.42, length(vec2(gx, gy)));
      c = mix(c, vec3(0.05, 0.04, 0.09), edge * edgeStrength);
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }
  `,
};

/** Render -> (ambient occlusion) -> tone map/sRGB -> (cel look). Passes can be switched on and off while playing. */
export class PostPipeline {
  private readonly composer: EffectComposer;
  private readonly toonPass: ShaderPass;
  private gtao: GTAOPass | null = null;
  private flags: PostFlags;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.Camera;
  private width = 1;
  private height = 1;
  private aoFull = false;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, samples: number, flags: PostFlags) {
    this.scene = scene;
    this.camera = camera;
    this.flags = { ...flags };
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
      type: THREE.HalfFloatType,
      samples,
    });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    // Tone mapping + sRGB happen here, so banding and outlines work on display-ready colour.
    this.composer.addPass(new OutputPass());
    this.toonPass = new ShaderPass(ToonShader);
    this.composer.addPass(this.toonPass);
    this.setSize(size.x, size.y, renderer.getPixelRatio());
    this.configure(flags);
  }

  get active(): PostFlags { return { ...this.flags }; }

  configure(flags: PostFlags): void {
    this.flags = { ...flags };
    this.toonPass.enabled = flags.toon;
    if (flags.ao && !this.gtao) {
      const pass = new GTAOPass(this.scene, this.camera, Math.max(1, Math.round(this.width)), Math.max(1, Math.round(this.height)));
      pass.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1.2, scale: 1.1, samples: 12, distanceFallOff: 1, screenSpaceRadius: false });
      pass.blendIntensity = 0.85;
      this.composer.insertPass(pass, 1); // right after the scene render, before tone mapping and the cel pass
      this.gtao = pass;
    }
    if (this.gtao) this.gtao.enabled = flags.ao;
    this.applyAoSize();
  }

  /** Ultra/Cinematic may run AO at full resolution on a 4K buffer; everything else gets the cheaper size there. */
  setAoFullResolution(full: boolean): void {
    if (full === this.aoFull) return;
    this.aoFull = full;
    this.applyAoSize();
  }

  get aoScale(): number { return aoResolutionScale(this.height, this.aoFull); }

  private applyAoSize(): void {
    if (!this.gtao) return;
    const k = this.aoScale;
    this.gtao.setSize(Math.max(1, Math.round(this.width * k)), Math.max(1, Math.round(this.height * k)));
  }

  /** `width`/`height` are CSS pixels, as given to `renderer.setSize`. */
  setSize(width: number, height: number, pixelRatio: number): void {
    this.width = width * pixelRatio;
    this.height = height * pixelRatio;
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    this.toonPass.uniforms.texel.value.set(1 / Math.max(1, this.width), 1 / Math.max(1, this.height));
    this.applyAoSize(); // composer.setSize resized every pass to full size; re-apply the AO scale
  }

  render(): void {
    this.composer.render();
  }

  dispose(): void {
    this.gtao?.dispose();
    this.composer.dispose();
    this.toonPass.dispose();
  }
}
