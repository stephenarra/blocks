import { useLayoutEffect, useRef } from "react";
import { useThree } from "@react-three/fiber";
import {
  Bloom,
  EffectComposer,
  ToneMapping,
  Vignette,
  wrapEffect,
} from "@react-three/postprocessing";
import {
  BlendFunction,
  Effect,
  EffectAttribute,
  ToneMappingMode,
} from "postprocessing";
import {
  DataTexture,
  NoColorSpace,
  RepeatWrapping,
  Uniform,
  type Texture,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";
import type { VillageTimeOfDay } from "@blocks/core";
import { getVillageTexture } from "@/components/village/storybookShader";

/**
 * jsdom and a lost WebGL context must not mount the composer. A real
 * context reports a WebGL version string; stubs and headless canvases do not.
 */
const hasLiveWebGL = (renderer: WebGLRenderer): boolean => {
  try {
    const context = renderer.getContext();
    if (!context) return false;
    const version = context.getParameter(context.VERSION);
    return typeof version === "string" && /webgl/i.test(version);
  } catch {
    return false;
  }
};

const INK_FRAGMENT = /* glsl */ `
uniform float uDusk;
uniform sampler2D uPaper;
uniform float uHasPaper;

float storySampleLuma(vec2 sampleUv) {
  return dot(texture2D(inputBuffer, sampleUv).rgb, vec3(0.2126, 0.7152, 0.0722));
}

float storyLinearDepth(vec2 sampleUv) {
  return viewZToOrthographicDepth(getViewZ(readDepth(sampleUv)), cameraNear, cameraFar);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  vec2 nibCell = floor(uv * resolution * 0.08);
  float nibA = fract(sin(dot(nibCell, vec2(127.1, 311.7))) * 43758.5453);
  float nibB = fract(sin(dot(nibCell + vec2(4.2, 9.1), vec2(269.5, 183.3))) * 43758.5453);
  vec2 wobble = vec2(nibA - 0.5, nibB - 0.5) * texelSize * 0.9;
  vec2 suv = clamp(uv + wobble, vec2(0.0), vec2(1.0));

  // Second-derivative (Laplacian) depth discontinuity ONLY:
  // Keeps meadows, trees, and water soft and painterly while drawing a delicate
  // hand-inked pen contour on real architectural silhouettes, roofs, walls, and cliffs.
  float depthCenter = viewZToOrthographicDepth(getViewZ(depth), cameraNear, cameraFar);
  float depthRight = storyLinearDepth(suv + vec2(texelSize.x, 0.0));
  float depthLeft = storyLinearDepth(suv - vec2(texelSize.x, 0.0));
  float depthUp = storyLinearDepth(suv + vec2(0.0, texelSize.y));
  float depthDown = storyLinearDepth(suv - vec2(0.0, texelSize.y));
  float laplacian = abs(depthRight + depthLeft - 2.0 * depthCenter)
                  + abs(depthUp + depthDown - 2.0 * depthCenter);
  float depthEdge = smoothstep(0.0012, 0.0038, laplacian);

  float distGate = 1.0 - smoothstep(30.0, 70.0, abs(getViewZ(depth)));
  float ink = depthEdge * distGate;

  // Delicate warm sepia pen ink (#33261c)
  vec3 inkColor = vec3(0.200, 0.149, 0.110);
  vec3 color = mix(inputColor.rgb, inkColor, ink * mix(0.46, 0.34, uDusk));

  // Subtle cold-pressed watercolor paper tooth (normalized so it never darkens)
  vec3 storyPaper = vec3(1.010, 1.000, 0.978);
  vec3 fiber = storyPaper;
  if (uHasPaper > 0.5) {
    vec3 sampled = texture2D(uPaper, uv * 1.5).rgb;
    fiber = storyPaper * (0.96 + sampled * 0.08);
  }
  color *= mix(vec3(1.0), fiber, mix(0.28, 0.18, uDusk));

  outputColor = vec4(color, inputColor.a);
}
`;

const paperFallback = (): DataTexture => {
  const texture = new DataTexture(new Uint8Array([250, 244, 232, 255]), 1, 1);
  texture.name = "storybook-paper-post-fallback";
  texture.colorSpace = NoColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
};

/**
 * Crisp sepia pen-and-ink over the watercolor frame, seated on warm cold-pressed paper.
 * A luma Sobel plus a depth gradient, wobbling by a couple of pixels so the nib
 * draws the silhouette instead of tracing a hard vector edge.
 */
export class StorybookInkEffect extends Effect {
  private readonly paperMap: Texture | null;

  constructor(options?: { dusk?: number }) {
    const paper = getVillageTexture("paper", 2, 2);
    super("StorybookInkEffect", INK_FRAGMENT, {
      blendFunction: BlendFunction.NORMAL,
      attributes: EffectAttribute.CONVOLUTION | EffectAttribute.DEPTH,
      uniforms: new Map<string, Uniform>([
        ["uDusk", new Uniform(options?.dusk ?? 0)],
        ["uPaper", new Uniform(paper ?? paperFallback())],
        ["uHasPaper", new Uniform(0)],
      ]),
    });
    this.paperMap = paper;
  }

  override update(
    renderer: WebGLRenderer,
    inputBuffer: WebGLRenderTarget,
    deltaTime?: number,
  ): void {
    super.update(renderer, inputBuffer, deltaTime);
    if (!this.paperMap) return;
    const image = this.paperMap.image as { width?: number } | undefined;
    if (!image || (image.width ?? 0) <= 0) return;
    const uniform = this.uniforms.get("uHasPaper");
    if (uniform && uniform.value !== 1) uniform.value = 1;
  }

  set dusk(value: number) {
    const uniform = this.uniforms.get("uDusk");
    if (uniform) uniform.value = value;
  }

  get dusk(): number {
    const uniform = this.uniforms.get("uDusk");
    return typeof uniform?.value === "number" ? uniform.value : 0;
  }
}

const StorybookInk = wrapEffect(StorybookInkEffect);

/**
 * Hearth bloom, pen-and-ink edges, filmic tone, and a soft vignette.
 * Stays unmounted without a live WebGL context so jsdom tests never touch the composer.
 */
export function StorybookPostStack({
  enabled,
  timeOfDay,
}: {
  enabled: boolean;
  timeOfDay: VillageTimeOfDay;
}) {
  const gl = useThree((state) => state.gl);
  const inkRef = useRef<StorybookInkEffect>(null);
  const live = enabled && hasLiveWebGL(gl);

  useLayoutEffect(() => {
    if (inkRef.current) inkRef.current.dusk = timeOfDay === "dusk" ? 1 : 0;
  }, [timeOfDay, live]);

  if (!live) return null;

  return (
    <EffectComposer multisampling={0} depthBuffer>
      <Bloom luminanceThreshold={1.05} intensity={0.48} mipmapBlur />
      <StorybookInk ref={inkRef} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette
        offset={0.48}
        darkness={timeOfDay === "dusk" ? 0.28 : 0.22}
      />
    </EffectComposer>
  );
}
