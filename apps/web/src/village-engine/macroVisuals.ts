/**
 * Watercolor 3D visual layer for the map-level macro village simulation:
 * - Organic desire paths / stepping stones driven by `fields.traffic`
 * - Golden hearth/lantern warmth pools driven by `fields.warmth`
 * - Macro-sprouted cottages, gardens, and glowing lanterns scaled by `tier` and `condition`
 * - Charming instanced ambient residents reflecting live population growth & macro events
 *
 * Pure Three.js layer with full `dispose()` cleanup.
 */

import * as THREE from "three";
import type { villageMacro } from "@blocks/core";

export interface MacroVisualLayer {
  readonly group: THREE.Group;
  update(dt: number, state: villageMacro.MacroVillageState, heightMap?: Float32Array): void;
  dispose(): void;
}

const GRID_SIZE = 24;
const HALF = GRID_SIZE / 2;
const MAX_PATH_DOTS = GRID_SIZE * GRID_SIZE;
const MAX_WARMTH_POOLS = 48;
const MAX_DISTRICTS = 24;
const MAX_GHOSTS = 32;
const MAX_COBBLE = 140;
const MAX_CLIFF_STEPS = 32;
const MAX_WILDFLOWERS = MAX_GHOSTS * 3;

const PALE_MIST_COLOR = new THREE.Color(0xcfd3d6);
const BASE_COTTAGE_ROOF_COLOR = new THREE.Color(0xc46b4b);
const BASE_GARDEN_LEAF_COLOR = new THREE.Color(0x6c9c59);
const BASE_COBBLE_COLOR = new THREE.Color(0xa8a49c);
const BASE_CLIFF_STEP_COLOR = new THREE.Color(0x9a9488);
const GHOST_STONE_COLOR = 0x9ca48f;

type MacroDistrictKind =
  | "hamlet"
  | "market_terrace"
  | "harbor_quarter"
  | "lantern_walk"
  | "cliff_lookout";

const DISTRICT_COLORS: Record<MacroDistrictKind, number> = {
  hamlet: 0xf3d1b0,
  market_terrace: 0xc7d19f,
  harbor_quarter: 0x9ec0cc,
  lantern_walk: 0xffd98a,
  cliff_lookout: 0xd98a6c,
};

const DISTRICT_ROOF_COLORS: Record<MacroDistrictKind, number> = {
  harbor_quarter: 0x6b8799,
  cliff_lookout: 0xc86446,
  hamlet: 0xd29c57,
  market_terrace: 0x7d9868,
  lantern_walk: 0xc48a4b,
};

const WILDFLOWER_COLORS = [0xf2a7b8, 0xf7e19c, 0xcab8e6, 0xa8d8c9];

interface MacroDistrictLike {
  id: string;
  kind: MacroDistrictKind;
  label: string;
  x: number;
  z: number;
  radius: number;
  buildingIds: string[];
}

interface MacroGhostLike {
  id: string;
  kind: string;
  x: number;
  z: number;
  ttlSeconds: number;
  maxTtlSeconds: number;
}

interface MacroInfrastructureLike {
  kind: string;
  x: number;
  z: number;
}

interface MacroActiveProjectLike {
  id: string;
  x: number;
  z: number;
  stage: number;
}

type MacroBuildingExtra = villageMacro.MacroBuilding & {
  districtKind?: MacroDistrictKind;
  variant?: number;
};

function gridToWorld(gx: number, gz: number): [number, number] {
  return [gx - HALF + 0.5, gz - HALF + 0.5];
}

const SEASON_PATH_COLORS: Record<villageMacro.MacroSeason, number> = {
  spring: 0xc8b48e,
  summer: 0xd4be92,
  autumn: 0xc2996f,
  winter: 0xd6d2cc,
};

export function createMacroVisualLayer(): MacroVisualLayer {
  const group = new THREE.Group();
  group.name = "village-macro-visuals";

  // 1. Desire path instanced soft oval washes
  const pathGeo = new THREE.CircleGeometry(0.42, 10);
  pathGeo.rotateX(-Math.PI / 2);
  const pathMat = new THREE.MeshBasicMaterial({
    color: SEASON_PATH_COLORS.spring,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const pathMesh = new THREE.InstancedMesh(pathGeo, pathMat, MAX_PATH_DOTS);
  pathMesh.name = "macro-desire-paths";
  pathMesh.count = 0;
  pathMesh.frustumCulled = false;
  group.add(pathMesh);

  // 2. Golden warmth glow pools under warm buildings
  const warmthGeo = new THREE.CircleGeometry(1.45, 16);
  warmthGeo.rotateX(-Math.PI / 2);
  const warmthMat = new THREE.MeshBasicMaterial({
    color: 0xffd27a,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
  });
  const warmthMesh = new THREE.InstancedMesh(warmthGeo, warmthMat, MAX_WARMTH_POOLS);
  warmthMesh.name = "macro-warmth-pools";
  warmthMesh.count = 0;
  warmthMesh.frustumCulled = false;
  group.add(warmthMesh);

  // 2b. Emergent District ground washes
  const districtGeo = new THREE.CircleGeometry(1, 20);
  districtGeo.rotateX(-Math.PI / 2);
  const districtMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    vertexColors: false,
  });
  const districtMesh = new THREE.InstancedMesh(districtGeo, districtMat, MAX_DISTRICTS);
  districtMesh.name = "macro-district-washes";
  districtMesh.count = 0;
  districtMesh.frustumCulled = false;
  group.add(districtMesh);

  // 2c. Ghost foundation memory rings
  const ghostGeo = new THREE.RingGeometry(0.32, 0.46, 12);
  ghostGeo.rotateX(-Math.PI / 2);
  const ghostMat = new THREE.MeshBasicMaterial({
    color: GHOST_STONE_COLOR,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
  });
  const ghostMesh = new THREE.InstancedMesh(ghostGeo, ghostMat, MAX_GHOSTS);
  ghostMesh.name = "macro-ghost-rings";
  ghostMesh.count = 0;
  ghostMesh.frustumCulled = false;
  group.add(ghostMesh);

  // 2d. Wildflower reclaim blossoms on aging ghosts
  const wildflowerGeo = new THREE.SphereGeometry(0.055, 5, 4);
  const wildflowerMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
  });
  const wildflowerMesh = new THREE.InstancedMesh(wildflowerGeo, wildflowerMat, MAX_WILDFLOWERS);
  wildflowerMesh.name = "macro-ghost-wildflowers";
  wildflowerMesh.count = 0;
  wildflowerMesh.frustumCulled = false;
  group.add(wildflowerMesh);

  // 2e. Organic infrastructure layers (cobble lanes & cliff steps)
  const cobbleGeo = new THREE.CircleGeometry(0.28, 8);
  cobbleGeo.rotateX(-Math.PI / 2);
  const cobbleMat = new THREE.MeshStandardMaterial({
    color: BASE_COBBLE_COLOR,
    roughness: 0.94,
    metalness: 0.0,
  });
  const cobbleMesh = new THREE.InstancedMesh(cobbleGeo, cobbleMat, MAX_COBBLE);
  cobbleMesh.name = "macro-cobble-lanes";
  cobbleMesh.count = 0;
  cobbleMesh.frustumCulled = false;
  group.add(cobbleMesh);

  const cliffStepGeo = new THREE.BoxGeometry(0.56, 0.14, 0.38);
  const cliffStepMat = new THREE.MeshStandardMaterial({
    color: BASE_CLIFF_STEP_COLOR,
    roughness: 0.92,
    metalness: 0.0,
  });
  const cliffStepMesh = new THREE.InstancedMesh(cliffStepGeo, cliffStepMat, MAX_CLIFF_STEPS);
  cliffStepMesh.name = "macro-cliff-steps";
  cliffStepMesh.count = 0;
  cliffStepMesh.frustumCulled = false;
  group.add(cliffStepMesh);

  // 3. Shared geometries & materials for sprouted macro buildings
  const cottageBodyGeo = new THREE.BoxGeometry(0.62, 0.44, 0.62);
  const cottageTallBodyGeo = new THREE.BoxGeometry(0.64, 0.62, 0.64);
  const cottageManorBaseGeo = new THREE.BoxGeometry(0.72, 0.72, 0.72);
  const cottageRoofGeo = new THREE.ConeGeometry(0.54, 0.38, 4);
  cottageRoofGeo.rotateY(Math.PI / 4);
  const cottageGableGeo = new THREE.ConeGeometry(0.46, 0.44, 4);
  cottageGableGeo.rotateY(Math.PI / 4);
  const cottageChimneyGeo = new THREE.BoxGeometry(0.12, 0.28, 0.12);
  const flagPoleGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.34, 5);
  const flagBannerGeo = new THREE.BoxGeometry(0.18, 0.1, 0.025);

  const gardenBedGeo = new THREE.BoxGeometry(0.76, 0.12, 0.76);
  const gardenLeafGeo = new THREE.SphereGeometry(0.16, 7, 6);
  const gardenBlossomGeo = new THREE.SphereGeometry(0.075, 6, 5);

  const lanternPostGeo = new THREE.CylinderGeometry(0.04, 0.05, 0.55, 6);
  const lanternTallPostGeo = new THREE.CylinderGeometry(0.045, 0.055, 0.72, 6);
  const lanternPedestalGeo = new THREE.BoxGeometry(0.24, 0.14, 0.24);
  const lanternGlowGeo = new THREE.SphereGeometry(0.13, 8, 8);
  const lanternLargeGlowGeo = new THREE.SphereGeometry(0.165, 8, 8);

  // Era project landmark geometries
  const projectRingGeo = new THREE.TorusGeometry(0.58, 0.08, 6, 16);
  projectRingGeo.rotateX(Math.PI / 2);
  const projectScaffoldGeo = new THREE.CylinderGeometry(0.035, 0.04, 0.85, 6);
  const projectTowerGeo = new THREE.CylinderGeometry(0.32, 0.42, 0.95, 8);
  const projectCrownGeo = new THREE.SphereGeometry(0.2, 10, 10);

  const cottageWallMat = new THREE.MeshStandardMaterial({
    color: 0xf4ead8,
    roughness: 0.92,
    metalness: 0.0,
  });
  const cottageRoofMat = new THREE.MeshStandardMaterial({
    color: BASE_COTTAGE_ROOF_COLOR,
    roughness: 0.88,
    metalness: 0.0,
  });
  const stoneAccentMat = new THREE.MeshStandardMaterial({
    color: 0x8e8a82,
    roughness: 0.93,
    metalness: 0.0,
  });
  const bannerMat = new THREE.MeshStandardMaterial({
    color: 0xd96b52,
    roughness: 0.82,
    metalness: 0.0,
  });
  const gardenSoilMat = new THREE.MeshStandardMaterial({
    color: 0x7c5c3e,
    roughness: 0.95,
  });
  const gardenLeafMat = new THREE.MeshStandardMaterial({
    color: BASE_GARDEN_LEAF_COLOR,
    roughness: 0.85,
  });
  const gardenBlossomMat = new THREE.MeshStandardMaterial({
    color: 0xf2a7b8,
    roughness: 0.8,
  });
  const lanternPostMat = new THREE.MeshStandardMaterial({
    color: 0x4b4036,
    roughness: 0.9,
  });
  const lanternGlowMat = new THREE.MeshBasicMaterial({
    color: 0xffd27a,
  });
  const projectWoodMat = new THREE.MeshStandardMaterial({
    color: 0x8a6846,
    roughness: 0.9,
  });
  const projectBeaconMat = new THREE.MeshBasicMaterial({
    color: 0xffd670,
  });

  const districtRoofMats: Record<MacroDistrictKind, THREE.MeshStandardMaterial> = {
    harbor_quarter: new THREE.MeshStandardMaterial({
      color: DISTRICT_ROOF_COLORS.harbor_quarter,
      roughness: 0.88,
      metalness: 0.0,
    }),
    cliff_lookout: new THREE.MeshStandardMaterial({
      color: DISTRICT_ROOF_COLORS.cliff_lookout,
      roughness: 0.88,
      metalness: 0.0,
    }),
    hamlet: new THREE.MeshStandardMaterial({
      color: DISTRICT_ROOF_COLORS.hamlet,
      roughness: 0.88,
      metalness: 0.0,
    }),
    market_terrace: new THREE.MeshStandardMaterial({
      color: DISTRICT_ROOF_COLORS.market_terrace,
      roughness: 0.88,
      metalness: 0.0,
    }),
    lantern_walk: new THREE.MeshStandardMaterial({
      color: DISTRICT_ROOF_COLORS.lantern_walk,
      roughness: 0.88,
      metalness: 0.0,
    }),
  };

  const sproutedGroup = new THREE.Group();
  sproutedGroup.name = "macro-sprouted-buildings";
  group.add(sproutedGroup);

  const projectGroup = new THREE.Group();
  projectGroup.name = "macro-era-project";
  projectGroup.visible = false;
  group.add(projectGroup);

  const buildingMeshes = new Map<string, THREE.Group>();
  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();
  const tmpSeasonColor = new THREE.Color();
  let projectBeaconRef: THREE.Mesh | null = null;
  let disposed = false;

  function getRoofMat(districtKind?: MacroDistrictKind): THREE.MeshStandardMaterial {
    if (districtKind && districtKind in districtRoofMats) {
      return districtRoofMats[districtKind];
    }
    return cottageRoofMat;
  }

  function populateBuildingMesh(
    bGroup: THREE.Group,
    kind: villageMacro.MacroBuildingKind,
    tier: number,
    districtKind?: MacroDistrictKind,
  ): void {
    bGroup.clear();
    bGroup.userData.kind = kind;
    bGroup.userData.tier = tier;
    bGroup.userData.districtKind = districtKind ?? null;

    if (kind === "garden") {
      const bed = new THREE.Mesh(gardenBedGeo, gardenSoilMat);
      bed.position.y = 0.06;
      bGroup.add(bed);
      const offsets: Array<[number, number]> = [
        [-0.18, -0.16],
        [0.18, -0.14],
        [0, 0.16],
      ];
      for (const [ox, oz] of offsets) {
        const leaf = new THREE.Mesh(gardenLeafGeo, gardenLeafMat);
        leaf.position.set(ox, 0.16, oz);
        bGroup.add(leaf);
      }
      if (tier >= 2) {
        const blossoms: Array<[number, number, number]> = [
          [-0.14, 0.28, -0.1],
          [0.15, 0.27, -0.12],
          [0.02, 0.29, 0.15],
        ];
        for (const [bx, by, bz] of blossoms) {
          const blossom = new THREE.Mesh(gardenBlossomGeo, gardenBlossomMat);
          blossom.position.set(bx, by, bz);
          bGroup.add(blossom);
        }
      }
    } else if (kind === "lantern") {
      if (tier >= 2) {
        const pedestal = new THREE.Mesh(lanternPedestalGeo, stoneAccentMat);
        pedestal.position.y = 0.07;
        bGroup.add(pedestal);
        const post = new THREE.Mesh(lanternTallPostGeo, lanternPostMat);
        post.position.y = 0.46;
        bGroup.add(post);
        const glow = new THREE.Mesh(lanternLargeGlowGeo, lanternGlowMat);
        glow.position.y = 0.88;
        bGroup.add(glow);
      } else {
        const post = new THREE.Mesh(lanternPostGeo, lanternPostMat);
        post.position.y = 0.27;
        bGroup.add(post);
        const glow = new THREE.Mesh(lanternGlowGeo, lanternGlowMat);
        glow.position.y = 0.6;
        bGroup.add(glow);
      }
    } else {
      const roofMat = getRoofMat(districtKind);
      if (tier >= 3) {
        const base = new THREE.Mesh(cottageManorBaseGeo, cottageWallMat);
        base.position.y = 0.36;
        bGroup.add(base);
        const gable = new THREE.Mesh(cottageGableGeo, roofMat);
        gable.position.y = 0.92;
        bGroup.add(gable);
        const pole = new THREE.Mesh(flagPoleGeo, lanternPostMat);
        pole.position.set(0, 1.24, 0);
        bGroup.add(pole);
        const flag = new THREE.Mesh(flagBannerGeo, bannerMat);
        flag.position.set(0.09, 1.35, 0);
        bGroup.add(flag);
      } else if (tier === 2) {
        const body = new THREE.Mesh(cottageTallBodyGeo, cottageWallMat);
        body.position.y = 0.31;
        bGroup.add(body);
        const roof = new THREE.Mesh(cottageRoofGeo, roofMat);
        roof.position.y = 0.78;
        bGroup.add(roof);
        const chimney = new THREE.Mesh(cottageChimneyGeo, stoneAccentMat);
        chimney.position.set(0.18, 0.84, -0.14);
        bGroup.add(chimney);
      } else {
        const body = new THREE.Mesh(cottageBodyGeo, cottageWallMat);
        body.position.y = 0.22;
        bGroup.add(body);
        const roof = new THREE.Mesh(cottageRoofGeo, roofMat);
        roof.position.y = 0.6;
        bGroup.add(roof);
      }
    }
  }

  function rebuildProjectGroup(id: string, stage: number): void {
    projectGroup.clear();
    projectBeaconRef = null;
    projectGroup.userData.key = `${id}:${stage}`;

    // Stage 0+: stone foundation ring
    const ring = new THREE.Mesh(projectRingGeo, stoneAccentMat);
    ring.position.y = 0.06;
    projectGroup.add(ring);

    if (stage >= 1) {
      // Stage 1+: timber scaffolding posts
      const postAngles = [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2];
      for (const a of postAngles) {
        const post = new THREE.Mesh(projectScaffoldGeo, projectWoodMat);
        post.position.set(Math.cos(a) * 0.44, 0.44, Math.sin(a) * 0.44);
        projectGroup.add(post);
      }
    }

    if (stage >= 2) {
      // Stage 2+: rising tower / pavilion body
      const tower = new THREE.Mesh(projectTowerGeo, cottageWallMat);
      tower.position.y = 0.52;
      projectGroup.add(tower);
    }

    if (stage >= 3) {
      // Stage 3: completed crown / beacon orb that pulses warm gold
      const beacon = new THREE.Mesh(projectCrownGeo, projectBeaconMat);
      beacon.position.y = 1.22;
      projectGroup.add(beacon);
      projectBeaconRef = beacon;
    }
  }

  function sampleY(gx: number, gz: number, heightMap?: Float32Array): number {
    if (!heightMap) return 0;
    const tx = Math.max(0, Math.min(GRID_SIZE - 1, Math.round(gx)));
    const tz = Math.max(0, Math.min(GRID_SIZE - 1, Math.round(gz)));
    return heightMap[tz * GRID_SIZE + tx] ?? 0;
  }

  function update(
    _dt: number,
    state: villageMacro.MacroVillageState,
    heightMap?: Float32Array,
  ): void {
    if (disposed) return;

    const isFeast = state.activeEvent.kind === "lantern_feast";
    const feastPulse = isFeast ? 1 + Math.sin(state.timeSeconds * 3.2) * 0.18 : 1;

    // Watercolor Pale Mist desaturation factor from active mist banks
    let maxMist = 0;
    for (const bank of state.mist.banks) {
      if (bank.intensity > maxMist) maxMist = bank.intensity;
    }
    const mistBlend = Math.min(1, Math.max(0, maxMist)) * 0.65;

    // 1. Seasonal desire path tint (gently desaturated by Pale Mist) & matrices
    tmpSeasonColor.setHex(SEASON_PATH_COLORS[state.season]);
    pathMat.color.copy(tmpSeasonColor).lerp(PALE_MIST_COLOR, mistBlend);
    cottageRoofMat.color.copy(BASE_COTTAGE_ROOF_COLOR).lerp(PALE_MIST_COLOR, mistBlend);
    for (const dk of Object.keys(districtRoofMats) as MacroDistrictKind[]) {
      tmpColor.setHex(DISTRICT_ROOF_COLORS[dk]);
      districtRoofMats[dk].color.copy(tmpColor).lerp(PALE_MIST_COLOR, mistBlend);
    }
    gardenLeafMat.color.copy(BASE_GARDEN_LEAF_COLOR).lerp(PALE_MIST_COLOR, mistBlend);
    cobbleMat.color.copy(BASE_COBBLE_COLOR).lerp(PALE_MIST_COLOR, mistBlend);
    cliffStepMat.color.copy(BASE_CLIFF_STEP_COLOR).lerp(PALE_MIST_COLOR, mistBlend);
    let pathCount = 0;
    const size = state.fields.size;
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        const traffic = state.fields.traffic[z * size + x] ?? 0;
        if (traffic < 0.18) continue;
        const [wx, wz] = gridToWorld(x, z);
        const s = 0.55 + Math.min(1, traffic) * 0.55;
        dummy.position.set(wx, sampleY(x, z, heightMap) + 0.035, wz);
        dummy.scale.set(s, 1, s);
        dummy.rotation.set(0, (x * 1.7 + z * 2.3) % (Math.PI * 2), 0);
        dummy.updateMatrix();
        pathMesh.setMatrixAt(pathCount++, dummy.matrix);
      }
    }
    pathMesh.count = pathCount;
    pathMesh.instanceMatrix.needsUpdate = true;

    // 2. Golden warmth pools around warm buildings
    warmthMat.opacity = isFeast ? 0.26 * feastPulse : 0.15;
    let warmthCount = 0;
    for (const b of state.buildings) {
      if (warmthCount >= MAX_WARMTH_POOLS) break;
      if (
        b.kind !== "hearth" &&
        b.kind !== "lantern" &&
        b.kind !== "cottage" &&
        b.kind !== "landmark"
      ) {
        continue;
      }
      const [wx, wz] = gridToWorld(b.x, b.z);
      const baseScale = b.kind === "hearth" || b.kind === "landmark" ? 1.45 : b.kind === "lantern" ? 1.05 : 0.9;
      const scale = baseScale * (0.7 + b.condition * 0.3) * (isFeast ? 1.15 : 1);
      dummy.position.set(wx, sampleY(b.x, b.z, heightMap) + 0.045, wz);
      dummy.scale.set(scale, 1, scale);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      warmthMesh.setMatrixAt(warmthCount++, dummy.matrix);
    }
    warmthMesh.count = warmthCount;
    warmthMesh.instanceMatrix.needsUpdate = true;

    // 2b. Emergent District ground washes
    const districts = (state as { districts?: MacroDistrictLike[] }).districts ?? [];
    const districtCount = Math.min(MAX_DISTRICTS, districts.length);
    for (let i = 0; i < districtCount; i++) {
      const d = districts[i]!;
      const [wx, wz] = gridToWorld(d.x, d.z);
      const scale = Math.max(0.5, d.radius * 0.55);
      dummy.position.set(wx, sampleY(d.x, d.z, heightMap) + 0.025, wz);
      dummy.scale.set(scale, 1, scale);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      districtMesh.setMatrixAt(i, dummy.matrix);
      tmpColor.setHex(DISTRICT_COLORS[d.kind] ?? DISTRICT_COLORS.hamlet);
      districtMesh.setColorAt(i, tmpColor);
    }
    districtMesh.count = districtCount;
    districtMesh.instanceMatrix.needsUpdate = true;
    if (districtMesh.instanceColor) {
      districtMesh.instanceColor.needsUpdate = true;
    }

    // 2c. Ghost foundation memory rings & 2d. wildflower reclaim aging
    const ghosts = (state as { ghosts?: MacroGhostLike[] }).ghosts ?? [];
    const ghostCount = Math.min(MAX_GHOSTS, ghosts.length);
    let maxGhostFade = 0;
    let wildflowerCount = 0;
    for (let i = 0; i < ghostCount; i++) {
      const g = ghosts[i]!;
      const fade = g.maxTtlSeconds > 0 ? Math.min(1, Math.max(0, g.ttlSeconds / g.maxTtlSeconds)) : 0;
      if (fade > maxGhostFade) maxGhostFade = fade;
      const [wx, wz] = gridToWorld(g.x, g.z);
      const scale = 0.85 + fade * 0.2;
      const gy = sampleY(g.x, g.z, heightMap);
      dummy.position.set(wx, gy + 0.03, wz);
      dummy.scale.set(scale, 1, scale);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      ghostMesh.setMatrixAt(i, dummy.matrix);

      if (fade < 0.8 && wildflowerCount + 3 <= MAX_WILDFLOWERS) {
        const bloom = Math.min(1, (0.8 - fade) / 0.5);
        for (let k = 0; k < 3; k++) {
          const angle = i * 2.1 + k * ((Math.PI * 2) / 3);
          const radius = 0.22 + (k % 2) * 0.14;
          const fs = 0.65 + bloom * 0.7;
          dummy.position.set(wx + Math.cos(angle) * radius, gy + 0.055, wz + Math.sin(angle) * radius);
          dummy.scale.setScalar(fs);
          dummy.rotation.set(0, 0, 0);
          dummy.updateMatrix();
          wildflowerMesh.setMatrixAt(wildflowerCount, dummy.matrix);
          tmpColor.setHex(WILDFLOWER_COLORS[(i + k) % WILDFLOWER_COLORS.length]!);
          wildflowerMesh.setColorAt(wildflowerCount, tmpColor);
          wildflowerCount++;
        }
      }
    }
    ghostMesh.count = ghostCount;
    ghostMesh.instanceMatrix.needsUpdate = true;
    ghostMat.opacity = ghostCount > 0 ? 0.55 * maxGhostFade : 0;
    wildflowerMesh.count = wildflowerCount;
    wildflowerMesh.instanceMatrix.needsUpdate = true;
    if (wildflowerMesh.instanceColor) {
      wildflowerMesh.instanceColor.needsUpdate = true;
    }

    // 2e. Organic infrastructure layers (cobble lanes & cliff steps)
    const infrastructure = (state as { infrastructure?: MacroInfrastructureLike[] }).infrastructure ?? [];
    let cobbleCount = 0;
    let cliffStepCount = 0;
    for (let i = 0; i < infrastructure.length; i++) {
      const cell = infrastructure[i]!;
      const [wx, wz] = gridToWorld(cell.x, cell.z);
      if (cell.kind === "cobble" && cobbleCount < MAX_COBBLE) {
        const sx = 0.95 + ((cell.x * 7 + cell.z * 3) % 5) * 0.08;
        const sz = 0.62 + ((cell.x * 5 + cell.z * 11) % 4) * 0.07;
        dummy.position.set(wx, sampleY(cell.x, cell.z, heightMap) + 0.04, wz);
        dummy.scale.set(sx, 1, sz);
        dummy.rotation.set(0, (cell.x * 1.3 + cell.z * 2.1) % (Math.PI * 2), 0);
        dummy.updateMatrix();
        cobbleMesh.setMatrixAt(cobbleCount++, dummy.matrix);
      } else if (cell.kind === "cliff_step" && cliffStepCount < MAX_CLIFF_STEPS) {
        dummy.position.set(wx, sampleY(cell.x, cell.z, heightMap) + 0.07, wz);
        dummy.scale.set(1, 1, 1);
        dummy.rotation.set(0, ((cell.x + cell.z) % 2) * 0.25, 0);
        dummy.updateMatrix();
        cliffStepMesh.setMatrixAt(cliffStepCount++, dummy.matrix);
      }
    }
    cobbleMesh.count = cobbleCount;
    cobbleMesh.instanceMatrix.needsUpdate = true;
    cliffStepMesh.count = cliffStepCount;
    cliffStepMesh.instanceMatrix.needsUpdate = true;

    // 3. Sync macro-sprouted (unpinned) buildings
    const seen = new Set<string>();
    for (const rawBuilding of state.buildings) {
      const b = rawBuilding as MacroBuildingExtra;
      if (b.pinned) continue;
      seen.add(b.id);
      let mesh = buildingMeshes.get(b.id);
      const nextDistrict = b.districtKind ?? null;
      if (!mesh) {
        mesh = new THREE.Group();
        populateBuildingMesh(mesh, b.kind, b.tier, b.districtKind);
        buildingMeshes.set(b.id, mesh);
        sproutedGroup.add(mesh);
      } else if (
        mesh.userData.kind !== b.kind ||
        mesh.userData.tier !== b.tier ||
        mesh.userData.districtKind !== nextDistrict
      ) {
        populateBuildingMesh(mesh, b.kind, b.tier, b.districtKind);
      }
      const [wx, wz] = gridToWorld(b.x, b.z);
      mesh.position.set(wx, sampleY(b.x, b.z, heightMap), wz);
      const tierScale = 0.72 + b.tier * 0.16;
      const condScale = 0.75 + b.condition * 0.25;
      mesh.scale.setScalar(tierScale * condScale);
      // Slight gentle lean if weathered by mist/age
      mesh.rotation.z = (1 - b.condition) * 0.14;
    }

    for (const [id, mesh] of buildingMeshes.entries()) {
      if (!seen.has(id)) {
        sproutedGroup.remove(mesh);
        buildingMeshes.delete(id);
      }
    }

    // 4. Multi-stage era project landmark
    const activeProject = (state as { activeProject?: MacroActiveProjectLike | null }).activeProject ?? null;
    if (activeProject) {
      const key = `${activeProject.id}:${activeProject.stage}`;
      if (projectGroup.userData.key !== key) {
        rebuildProjectGroup(activeProject.id, activeProject.stage);
      }
      const [px, pz] = gridToWorld(activeProject.x, activeProject.z);
      projectGroup.position.set(px, sampleY(activeProject.x, activeProject.z, heightMap), pz);
      projectGroup.visible = true;
      if (projectBeaconRef) {
        const pulse = 1 + Math.sin(state.timeSeconds * 2.8) * 0.14;
        projectBeaconRef.scale.setScalar(pulse);
      }
    } else {
      projectGroup.visible = false;
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    pathGeo.dispose();
    pathMat.dispose();
    warmthGeo.dispose();
    warmthMat.dispose();
    districtGeo.dispose();
    districtMat.dispose();
    ghostGeo.dispose();
    ghostMat.dispose();
    wildflowerGeo.dispose();
    wildflowerMat.dispose();
    cobbleGeo.dispose();
    cobbleMat.dispose();
    cliffStepGeo.dispose();
    cliffStepMat.dispose();
    cottageBodyGeo.dispose();
    cottageTallBodyGeo.dispose();
    cottageManorBaseGeo.dispose();
    cottageRoofGeo.dispose();
    cottageGableGeo.dispose();
    cottageChimneyGeo.dispose();
    flagPoleGeo.dispose();
    flagBannerGeo.dispose();
    gardenBedGeo.dispose();
    gardenLeafGeo.dispose();
    gardenBlossomGeo.dispose();
    lanternPostGeo.dispose();
    lanternTallPostGeo.dispose();
    lanternPedestalGeo.dispose();
    lanternGlowGeo.dispose();
    lanternLargeGlowGeo.dispose();
    projectRingGeo.dispose();
    projectScaffoldGeo.dispose();
    projectTowerGeo.dispose();
    projectCrownGeo.dispose();
    cottageWallMat.dispose();
    cottageRoofMat.dispose();
    stoneAccentMat.dispose();
    bannerMat.dispose();
    gardenSoilMat.dispose();
    gardenLeafMat.dispose();
    gardenBlossomMat.dispose();
    lanternPostMat.dispose();
    lanternGlowMat.dispose();
    projectWoodMat.dispose();
    projectBeaconMat.dispose();
    for (const mat of Object.values(districtRoofMats)) {
      mat.dispose();
    }
    buildingMeshes.clear();
    group.removeFromParent();
  }

  return { group, update, dispose };
}
