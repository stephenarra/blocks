import { useThree } from "@react-three/fiber";
import {
  Bloom,
  EffectComposer,
  ToneMapping,
} from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import type { WebGLRenderer } from "three";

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

export function PostStack({ enabled }: { enabled: boolean }) {
  const gl = useThree((state) => state.gl);
  if (!enabled || !hasLiveWebGL(gl)) return null;

  return (
    <EffectComposer multisampling={0}>
      <Bloom luminanceThreshold={0.9} intensity={0.35} mipmapBlur />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
}
