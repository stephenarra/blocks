import * as T from "three";
import { cottageWear } from "./cottageWear";
import { createTexturedWatercolorMaterial } from "./watercolor3D";

// RGB washes and contact darkening for a single dominant surface.
// Mixed materials still need authored boundaries before promotion.
export const pigmentProfiles = {
  stone: ["#e6ebdd", "#f6ebd9", 0.34],
  bark: ["#e2e8cc", "#f8dfc7", 0.52],
  oak: ["#dce5db", "#f6d8b9", 0.34],
  plaster: ["#f1ead6", "#ffe0c6", 0.24],
  cloth: ["#d4e4f0", "#ffe0c0", 0.1],
  fur: ["#eee9dc", "#ffe3cc", 0.06],
} as const;
export type PigmentProfile = keyof typeof pigmentProfiles;

export function surfaceFinish(
  profile: PigmentProfile,
  id: string,
  wet = false
) {
  const { age, soil, phase } = cottageWear(id);
  const [cool, warm, contact] = pigmentProfiles[profile];
  const tint = new T.Color(cool)
    .lerp(new T.Color(warm), soil)
    .lerp(new T.Color("white"), 0.18);
  return {
    tint,
    grain: new T.Vector3(phase, contact * (0.4 + age), wet ? 1 : 0),
  };
}

// A rig or review view owns the shader instances. The loaded textures,
// geometry, skeleton and scene ink material remain shared.
export function importedPaint(
  dusk: boolean,
  tint = "#ffffff",
  distant = false,
  finish?: ReturnType<typeof surfaceFinish>,
  face?: Parameters<typeof createTexturedWatercolorMaterial>[0]["face"]
) {
  const cache = new Map<T.Texture, Map<boolean, T.ShaderMaterial>>();
  return {
    wrap(source: T.Material, mesh: T.Mesh) {
      if (!(source instanceof T.MeshStandardMaterial && source.map))
        return source;
      const map = source.map;
      const colors = mesh.geometry.hasAttribute("color");
      const variants = cache.get(map) ?? new Map<boolean, T.ShaderMaterial>();
      cache.set(map, variants);
      let paint = variants.get(colors);
      if (!paint) {
        paint = createTexturedWatercolorMaterial({
          map,
          face,
          dusk,
          distant,
          tint: finish?.tint ?? tint,
          surface: finish?.grain,
          vertexColors: colors,
          edgeInk: 0.42,
        }).material;
        variants.set(colors, paint);
      }
      return paint;
    },
    dispose() {
      cache.forEach((variants) =>
        variants.forEach((material) => material.dispose())
      );
      cache.clear();
    },
  };
}

export function attachImportedInk(mesh: T.Mesh, ink: T.Material) {
  let hull: T.Mesh;
  if (mesh instanceof T.SkinnedMesh) {
    const skin = new T.SkinnedMesh(mesh.geometry, ink);
    skin.bindMode = mesh.bindMode;
    skin.bind(mesh.skeleton, mesh.bindMatrix);
    hull = skin;
  } else {
    hull = new T.Mesh(mesh.geometry, ink);
  }
  hull.raycast = () => null;
  mesh.add(hull);
  return hull;
}
