import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { VillageTimeOfDay } from "@blocks/core";
import { PostStack } from "@/components/editor/PostStack";

const DAY_SUN = new THREE.Color("#fff4dc");
const DUSK_SUN = new THREE.Color("#7da0d6");
const DAY_SKY = new THREE.Color("#b8dcff");
const DUSK_SKY = new THREE.Color("#23304d");
const DAY_GROUND = new THREE.Color("#8ea67c");
const DUSK_GROUND = new THREE.Color("#1a2436");
const DAY_BACKGROUND = new THREE.Color("#dceef5");
const DUSK_BACKGROUND = new THREE.Color("#23304d");
const DAY_FOG = new THREE.Color("#c9e4ef");
const DUSK_FOG = new THREE.Color("#26334f");
const DAY_RIM = new THREE.Color("#d5e6f6");
const DUSK_RIM = new THREE.Color("#d47a52");
const DAY_WATER = new THREE.Color("#5fa3b8");
const DUSK_WATER = new THREE.Color("#25435e");
const DAY_SEABED = new THREE.Color("#1f5c6e");
const DUSK_SEABED = new THREE.Color("#101e30");

const DAY_SUN_POS = new THREE.Vector3(12, 22, 9);
const DUSK_SUN_POS = new THREE.Vector3(-7, 16, -13);
const DAY_RIM_POS = new THREE.Vector3(-14, 11, -16);
const DUSK_RIM_POS = new THREE.Vector3(1.5, 2.6, -18);
const DAY_SUN_TUPLE: [number, number, number] = [12, 22, 9];
const DUSK_SUN_TUPLE: [number, number, number] = [-7, 16, -13];
const DAY_RIM_TUPLE: [number, number, number] = [-14, 11, -16];
const DUSK_RIM_TUPLE: [number, number, number] = [1.5, 2.6, -18];
const DAY_FOG_ARGS: [string, number, number] = ["#c9e4ef", 30, 98];
const DUSK_FOG_ARGS: [string, number, number] = ["#26334f", 16, 56];

const scratch = new THREE.Color();
const scratchSun = new THREE.Vector3();
const scratchRim = new THREE.Vector3();

const WATER_VARYING = /* glsl */ `
uniform float uTime;
varying vec2 vRippleUv;
`;

export interface VillageEnvironmentProps {
  timeOfDay: VillageTimeOfDay;
  enablePost?: boolean;
}

/**
 * Day-to-dusk light, a shadowed island stage, and a shimmering teal sea.
 * Colors ease in useFrame so lantern bloom and the horizon crossfade together.
 */
export function VillageEnvironment({
  timeOfDay,
  enablePost,
}: VillageEnvironmentProps) {
  const post = enablePost ?? true;
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const sunRef = useRef<THREE.DirectionalLight>(null);
  const rimRef = useRef<THREE.DirectionalLight>(null);
  const hemiRef = useRef<THREE.HemisphereLight>(null);
  const seabedRef = useRef<THREE.MeshStandardMaterial>(null);
  const blend = useRef(timeOfDay === "dusk" ? 1 : 0);
  const bootDusk = useRef(timeOfDay === "dusk");
  const waterTime = useRef({ value: 0 });

  const lookTarget = useMemo(() => new THREE.Object3D(), []);

  const waterMaterial = useMemo(() => {
    const material = new THREE.MeshStandardMaterial({
      color: bootDusk.current ? "#25435e" : "#5fa3b8",
      roughness: 0.18,
      metalness: 0.04,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = waterTime.current;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>\n${WATER_VARYING}`)
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
vRippleUv = position.xy;
float ripple = sin(position.x * 0.42 + uTime * 0.8) * cos(position.y * 0.36 - uTime * 0.55);
float swell = sin((position.x + position.y) * 0.16 + uTime * 0.32);
transformed.z += (ripple * 0.62 + swell) * 0.03;`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${WATER_VARYING}`)
        .replace(
          "#include <opaque_fragment>",
          `#include <opaque_fragment>
float sheen = 0.5 + 0.5 * sin(vRippleUv.x * 0.07 + uTime * 0.22);
float spark = sin(vRippleUv.x * 0.55 + uTime * 1.15) * cos(vRippleUv.y * 0.48 - uTime * 0.72);
float crest = smoothstep(0.62, 1.0, spark);
gl_FragColor.rgb += vec3(0.55, 0.75, 0.72) * sheen * 0.05;
gl_FragColor.rgb += vec3(0.82, 0.95, 0.96) * crest * 0.32;`
        );
    };
    material.customProgramCacheKey = () => "village-ocean-shimmer";
    return material;
  }, []);

  useEffect(() => () => waterMaterial.dispose(), [waterMaterial]);

  useEffect(() => {
    const previousMapping = gl.toneMapping;
    const previousExposure = gl.toneMappingExposure;
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = THREE.PCFSoftShadowMap;
    gl.toneMapping = post ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 1;
    return () => {
      gl.toneMapping = previousMapping;
      gl.toneMappingExposure = previousExposure;
    };
  }, [gl, post]);

  useEffect(() => {
    scene.add(lookTarget);
    return () => {
      scene.remove(lookTarget);
    };
  }, [lookTarget, scene]);

  useLayoutEffect(() => {
    const shadow = sunRef.current?.shadow;
    if (!shadow) return;
    shadow.camera.updateProjectionMatrix();
    shadow.needsUpdate = true;
  }, []);

  useFrame((_, delta) => {
    const target = timeOfDay === "dusk" ? 1 : 0;
    blend.current = THREE.MathUtils.damp(blend.current, target, 2.15, delta);
    const t = blend.current;
    waterTime.current.value += delta;

    const sun = sunRef.current;
    const rim = rimRef.current;
    const hemi = hemiRef.current;
    if (sun) {
      sun.color.copy(scratch.copy(DAY_SUN).lerp(DUSK_SUN, t));
      sun.intensity = THREE.MathUtils.lerp(2.2, 0.62, t);
      sun.position.copy(scratchSun.copy(DAY_SUN_POS).lerp(DUSK_SUN_POS, t));
      lookTarget.position.set(0, 0.25, 0);
      lookTarget.updateMatrixWorld();
    }
    if (rim) {
      rim.color.copy(scratch.copy(DAY_RIM).lerp(DUSK_RIM, t));
      rim.intensity = THREE.MathUtils.lerp(0.22, 1.05, t);
      rim.position.copy(scratchRim.copy(DAY_RIM_POS).lerp(DUSK_RIM_POS, t));
    }
    if (hemi) {
      hemi.color.copy(scratch.copy(DAY_SKY).lerp(DUSK_SKY, t));
      hemi.groundColor.copy(scratch.copy(DAY_GROUND).lerp(DUSK_GROUND, t));
      hemi.intensity = THREE.MathUtils.lerp(1.12, 0.4, t);
    }

    if (scene.background instanceof THREE.Color) {
      scene.background.copy(
        scratch.copy(DAY_BACKGROUND).lerp(DUSK_BACKGROUND, t)
      );
    }
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.color.copy(scratch.copy(DAY_FOG).lerp(DUSK_FOG, t));
      scene.fog.near = THREE.MathUtils.lerp(30, 16, t);
      scene.fog.far = THREE.MathUtils.lerp(98, 56, t);
    }

    waterMaterial.color.copy(scratch.copy(DAY_WATER).lerp(DUSK_WATER, t));
    waterMaterial.opacity =
      THREE.MathUtils.lerp(0.7, 0.8, t) +
      Math.sin(waterTime.current.value * 0.55) * 0.025;
    const seabed = seabedRef.current;
    if (seabed) {
      seabed.color.copy(scratch.copy(DAY_SEABED).lerp(DUSK_SEABED, t));
    }
  });

  const dusk = bootDusk.current;

  return (
    <group name="village-environment">
      <color attach="background" args={[dusk ? "#23304d" : "#dceef5"]} />
      <fog attach="fog" args={dusk ? DUSK_FOG_ARGS : DAY_FOG_ARGS} />

      <hemisphereLight
        ref={hemiRef}
        color={dusk ? "#23304d" : "#b8dcff"}
        groundColor={dusk ? "#1a2436" : "#8ea67c"}
        intensity={dusk ? 0.4 : 1.12}
      />
      <directionalLight
        ref={sunRef}
        castShadow
        target={lookTarget}
        color={dusk ? "#7da0d6" : "#fff4dc"}
        intensity={dusk ? 0.62 : 2.2}
        position={dusk ? DUSK_SUN_TUPLE : DAY_SUN_TUPLE}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.00018}
        shadow-normalBias={0.035}
        shadow-radius={2}
        shadow-camera-near={1}
        shadow-camera-far={64}
        shadow-camera-left={-14}
        shadow-camera-right={14}
        shadow-camera-top={14}
        shadow-camera-bottom={-14}
      />
      <directionalLight
        ref={rimRef}
        color={dusk ? "#d47a52" : "#d5e6f6"}
        intensity={dusk ? 1.05 : 0.22}
        position={dusk ? DUSK_RIM_TUPLE : DAY_RIM_TUPLE}
      />
      <primitive object={lookTarget} />

      <mesh
        name="village-seabed"
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.35, 0]}
        receiveShadow
      >
        <circleGeometry args={[72, 64]} />
        <meshStandardMaterial
          ref={seabedRef}
          color={dusk ? "#101e30" : "#1f5c6e"}
          roughness={1}
          metalness={0}
        />
      </mesh>

      <mesh
        name="village-water"
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.04, 0]}
        material={waterMaterial}
        renderOrder={1}
        receiveShadow
      >
        <circleGeometry args={[65, 80]} />
      </mesh>

      <PostStack enabled={post} />
    </group>
  );
}
