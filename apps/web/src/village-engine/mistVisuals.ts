import * as THREE from "three";

export interface MistWarmthSource {
  id?: string;
  x: number;
  z: number;
  radius?: number;
  intensity?: number;
}

export interface MistVisualState {
  active: boolean;
  intensity: number;
  phase?: string;
  warmthSources?: readonly MistWarmthSource[];
}

export interface MistVisualLayer {
  group: THREE.Group;
  update(dt: number, state: MistVisualState): void;
  dispose(): void;
}

export interface MistVisualOptions {
  islandSize?: number;
  cloudCount?: number;
}

interface CloudPuff {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  baseX: number;
  baseY: number;
  baseZ: number;
  speedX: number;
  speedZ: number;
  phase: number;
  baseOpacity: number;
  scale: number;
}

function createWatercolorCloudTexture(
  innerColor: string,
  midColor: string,
): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    const cx = size / 2;
    const cy = size / 2;
    const grad = ctx.createRadialGradient(cx, cy, size * 0.08, cx, cy, size * 0.5);
    grad.addColorStop(0, innerColor);
    grad.addColorStop(0.55, midColor);
    grad.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

export function createMistVisualLayer(
  options: MistVisualOptions = {},
): MistVisualLayer {
  const islandSize = options.islandSize ?? 24;
  const cloudCount = options.cloudCount ?? 18;
  const half = islandSize / 2;

  const group = new THREE.Group();
  group.name = "village-mist-visuals";

  const mistGroup = new THREE.Group();
  mistGroup.name = "village-mist-clouds";
  group.add(mistGroup);

  const warmthGroup = new THREE.Group();
  warmthGroup.name = "village-mist-warmth";
  group.add(warmthGroup);

  const cloudTexture = createWatercolorCloudTexture(
    "rgba(226, 232, 236, 0.72)",
    "rgba(210, 218, 224, 0.32)",
  );
  const washTexture = createWatercolorCloudTexture(
    "rgba(235, 239, 241, 0.55)",
    "rgba(216, 223, 228, 0.22)",
  );
  const hearthTexture = createWatercolorCloudTexture(
    "rgba(255, 214, 138, 0.65)",
    "rgba(244, 184, 96, 0.22)",
  );

  const cloudGeo = new THREE.PlaneGeometry(1, 1);
  cloudGeo.rotateX(-Math.PI / 2);

  const washGeo = new THREE.PlaneGeometry(islandSize * 1.15, islandSize * 1.15);
  washGeo.rotateX(-Math.PI / 2);
  const washMat = new THREE.MeshBasicMaterial({
    map: washTexture,
    color: 0xd8e0e5,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const washMesh = new THREE.Mesh(washGeo, washMat);
  washMesh.position.y = 0.6;
  mistGroup.add(washMesh);

  const clouds: CloudPuff[] = [];
  for (let i = 0; i < cloudCount; i++) {
    const seed = (i + 1) * 1.6180339;
    const fx = ((seed * 3.17) % 1) * 2 - 1;
    const fz = ((seed * 5.23) % 1) * 2 - 1;
    const scale = 5.5 + ((seed * 7.11) % 1) * 6.5;
    const baseOpacity = 0.2 + ((seed * 2.41) % 1) * 0.26;
    const baseY = 0.75 + ((seed * 4.09) % 1) * 2.4;

    const mat = new THREE.MeshBasicMaterial({
      map: cloudTexture,
      color: i % 2 === 0 ? 0xe4eaee : 0xcfd8df,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(cloudGeo, mat);
    mesh.scale.set(scale, 1, scale * (0.78 + ((seed * 1.9) % 0.45)));
    mesh.position.set(fx * half, baseY, fz * half);
    mistGroup.add(mesh);

    clouds.push({
      mesh,
      baseX: fx * half,
      baseY,
      baseZ: fz * half,
      speedX: (i % 2 === 0 ? 1 : -1) * (0.28 + ((seed * 3.7) % 0.35)),
      speedZ: ((i % 3) - 1) * 0.14,
      phase: seed * Math.PI * 2,
      baseOpacity,
      scale,
    });
  }

  const hearthGeo = new THREE.PlaneGeometry(1, 1);
  hearthGeo.rotateX(-Math.PI / 2);
  const warmthMeshes: Array<
    THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
  > = [];

  let time = 0;
  let currentIntensity = 0;

  function ensureWarmthMesh(index: number) {
    while (warmthMeshes.length <= index) {
      const mat = new THREE.MeshBasicMaterial({
        map: hearthTexture,
        color: 0xffd58a,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(hearthGeo, mat);
      mesh.position.y = 0.18;
      warmthGroup.add(mesh);
      warmthMeshes.push(mesh);
    }
    return warmthMeshes[index];
  }

  function update(dt: number, state: MistVisualState) {
    const safeDt = Math.max(0, Math.min(dt, 0.1));
    time += safeDt;

    const targetIntensity = state.active
      ? Math.max(0, Math.min(1, state.intensity))
      : 0;
    const lerp = 1 - Math.exp(-safeDt * 2.2);
    currentIntensity += (targetIntensity - currentIntensity) * lerp;

    const visible = currentIntensity > 0.005;
    group.visible = visible;
    if (!visible) return;

    washMat.opacity = currentIntensity * 0.34;
    washMesh.rotation.y = Math.sin(time * 0.05) * 0.06;

    const wrap = half + 4;
    for (let i = 0; i < clouds.length; i++) {
      const cloud = clouds[i];
      const offsetX =
        ((((cloud.baseX + time * cloud.speedX) + wrap) % (wrap * 2)) +
          wrap * 2) %
          (wrap * 2) -
        wrap;
      const offsetZ =
        cloud.baseZ + Math.sin(time * 0.18 + cloud.phase) * (1.2 + cloud.speedZ);
      cloud.mesh.position.x = offsetX;
      cloud.mesh.position.z = offsetZ;
      cloud.mesh.position.y =
        cloud.baseY + Math.sin(time * 0.35 + cloud.phase) * 0.18;
      cloud.mesh.material.opacity =
        currentIntensity *
        cloud.baseOpacity *
        (0.86 + 0.14 * Math.sin(time * 0.4 + cloud.phase));
    }

    const sources = state.warmthSources ?? [];
    for (let i = 0; i < sources.length; i++) {
      const src = sources[i];
      const mesh = ensureWarmthMesh(i);
      const radius = Math.max(1.5, src.radius ?? 3.8);
      const pulse = 0.92 + 0.08 * Math.sin(time * 2.6 + i * 1.7);
      const srcStrength = Math.max(0, Math.min(1, src.intensity ?? 1));
      mesh.visible = true;
      mesh.position.set(src.x, 0.18, src.z);
      mesh.scale.set(radius * 2 * pulse, 1, radius * 2 * pulse);
      mesh.material.opacity = currentIntensity * srcStrength * 0.48;
    }
    for (let i = sources.length; i < warmthMeshes.length; i++) {
      warmthMeshes[i].visible = false;
      warmthMeshes[i].material.opacity = 0;
    }
  }

  function dispose() {
    washGeo.dispose();
    washMat.dispose();
    cloudGeo.dispose();
    for (const cloud of clouds) {
      cloud.mesh.material.dispose();
    }
    hearthGeo.dispose();
    for (const mesh of warmthMeshes) {
      mesh.material.dispose();
    }
    cloudTexture.dispose();
    washTexture.dispose();
    hearthTexture.dispose();
    group.clear();
  }

  return { group, update, dispose };
}
