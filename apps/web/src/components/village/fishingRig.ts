import * as T from "three";
import { Paint, type Point } from "./crossing/paint";
import { castDistance, fisherScale } from "./waterfront";

const ROD_UP = new T.Vector3(0, 1, 0);
const ROD_DIRECTION = new T.Vector3(-0.39, 0.56, 0.88).normalize();
const ROD_BASE = new T.Vector3(-0.009, 0.38, 0.235);

export interface FishingMotion {
  t: number;
  tug: number;
  lift: number;
  sway: number;
}

/** A lively hand-built rod, bobber and line meant to sit in both paws. */
export function fishingRig(
  root: T.Group,
  material: T.Material,
  drop: number,
  inkMaterial?: T.Material
) {
  // Build a local frame whose +Y follows the rod toward the brook and whose
  // +Z points up. The line pulls the fine end down toward the float.
  const yAxis = ROD_DIRECTION.clone();
  const zAxis = ROD_UP.clone()
    .addScaledVector(yAxis, -ROD_UP.dot(yAxis))
    .normalize();
  const xAxis = new T.Vector3().crossVectors(yAxis, zAxis).normalize();
  const baseQuaternion = new T.Quaternion().setFromRotationMatrix(
    new T.Matrix4().makeBasis(xAxis, yAxis, zAxis)
  );

  const rodPivot = new T.Group();
  rodPivot.name = "fishing-rod";
  rodPivot.position.copy(ROD_BASE);
  rodPivot.quaternion.copy(baseQuaternion);
  root.add(rodPivot);

  const pole = new Paint();
  // Taper the cane toward the tip, with most of the bend past the last guide.
  const guides: Point[] = [
    [0, 0.36, -0.006],
    [0, 0.68, -0.027],
    [0, 0.92, -0.076],
  ];
  const tip: Point = [0, 1.055, -0.148];
  const shaft = new T.CatmullRomCurve3(
    [[0, 0.06, 0.002], ...guides, tip].map(([x, y, z]) => new T.Vector3(x, y, z))
  ).getPoints(18);
  for (let i = 1; i < shaft.length; i++) {
    const radius = 0.016 - 0.0006 * i;
    pole.rod(i === 18 ? "#735538" : "#b89a64",
      shaft[i - 1]!.toArray(), shaft[i]!.toArray(), radius + 0.0006, radius, 6);
  }
  // Leather-bound grip the otter can actually clasp.
  pole.rod("#7b5638", [0, -0.14, 0], [0, -0.02, 0], 0.022, 0.022, 8);
  pole.rod("#6b472f", [0, -0.02, 0], [0, 0.075, 0.002], 0.02, 0.018, 8);
  for (let i = 0; i < 4; i += 1) {
    const y = -0.118 + i * 0.04;
    pole.rod("#94704a", [0, y, 0], [0, y + 0.011, 0], 0.024, 0.024, 8);
  }
  // Brass reel hanging below the handle.
  pole.rod("#6d5a38", [0, 0.02, 0], [0, 0.02, -0.045], 0.009, 0.009, 6);
  pole.rod("#c79a4c", [-0.014, 0.02, -0.052], [0.014, 0.02, -0.052], 0.038, 0.038, 10);
  pole.rod("#8a6a36", [0.016, 0.02, -0.052], [0.016, 0.045, -0.052], 0.006, 0.006, 5);
  pole.oval("#8a6a36", [0.016, 0.05, -0.052], [0.012, 0.012, 0.012], undefined, 6);
  // Little brass line guides along the shaft.
  for (const [, y, z] of guides) {
    pole.rod("#c79a4c", [-0.022, y, z + 0.005], [0.022, y, z + 0.005], 0.005, 0.005, 5);
  }
  const rodGeo = pole.finish();
  const rod = new T.Mesh(rodGeo, material);
  rod.name = "fishing-rod-mesh";
  rod.raycast = () => null;
  if (inkMaterial) {
    const hull = new T.Mesh(rodGeo, inkMaterial);
    hull.raycast = () => null;
    rod.add(hull);
  }
  rodPivot.add(rod);

  const lowerGrip = new T.Object3D();
  lowerGrip.name = "rod-grip-lower";
  lowerGrip.position.set(0, -0.035, 0);
  rodPivot.add(lowerGrip);
  const upperGrip = new T.Object3D();
  upperGrip.name = "rod-grip-upper";
  upperGrip.position.set(0, 0.042, 0.001);
  rodPivot.add(upperGrip);
  const tipMarker = new T.Object3D();
  tipMarker.name = "rod-tip";
  tipMarker.position.set(...tip);
  rodPivot.add(tipMarker);

  const paint = new Paint();
  paint.oval("#cd513d", [0, 0.018, 0], [0.035, 0.046, 0.035], undefined, 8);
  paint.oval("#fff7de", [0, -0.009, 0], [0.036, 0.022, 0.036], undefined, 8);
  paint.rod("#6d5340", [0, 0.048, 0], [0, 0.092, 0], 0.007, 0.005, 5);
  const floatGeo = paint.finish();
  const float = new T.Mesh(floatGeo, material);
  float.name = "brook-float";
  float.raycast = () => null;
  if (inkMaterial) {
    const hull = new T.Mesh(floatGeo, inkMaterial);
    hull.raycast = () => null;
    float.add(hull);
  }
  const level = -drop / fisherScale;
  float.position.set(0, level, castDistance / fisherScale);

  const lineGeo = new T.CylinderGeometry(0.004, 0.004, 1, 5);
  const lineMat = new T.MeshBasicMaterial({ color: "#8a7959" });
  const line = new T.Mesh(lineGeo, lineMat);
  line.raycast = () => null;

  const rippleGeo = new T.RingGeometry(0.95, 1, 36, 1, 0.12, 5.8).rotateX(
    -Math.PI / 2
  );
  const rippleMat = new T.MeshBasicMaterial({
    color: "#fff8dc",
    transparent: true,
    depthWrite: false,
  });
  const ripple = new T.Mesh(rippleGeo, rippleMat);
  ripple.name = "float-ripple";
  ripple.position.copy(float.position);
  ripple.position.y += 0.012;
  ripple.raycast = () => null;
  for (const part of [float, line, ripple]) root.add(part);

  const tipLocal = new T.Vector3();
  const direction = new T.Vector3();
  const up = new T.Vector3(0, 1, 0);
  const deltaQ = new T.Quaternion();
  const deltaEuler = new T.Euler();

  const motionAt = (time: number): FishingMotion => {
    const t = T.MathUtils.euclideanModulo(time, 9);
    const pulse = (center: number, width: number) =>
      Math.exp(-(((t - center) / width) ** 2));
    const tug = Math.min(1, pulse(3, 0.12) + pulse(3.52, 0.19));
    const lift = pulse(4.12, 0.46);
    return { t, tug, lift, sway: Math.sin(time * 1.35) };
  };

  return {
    rodPivot,
    lowerGrip,
    upperGrip,
    tipMarker,
    motion: motionAt,
    update(time: number, head?: T.Object3D | null) {
      const motion = motionAt(time);
      const { t, tug, lift, sway } = motion;
      if (head) {
        head.rotation.x = 0.06 + 0.12 * tug - 0.1 * lift;
        head.rotation.y = 0.12 * Math.sin(time * 0.65) * (1 - lift);
      }
      // Keep the hands and rod together: the whole rod sways, dips on nibbles
      // and is lifted cleanly back with the catch.
      rodPivot.position.copy(ROD_BASE);
      rodPivot.position.x += 0.006 * sway;
      rodPivot.position.y += 0.004 * Math.sin(time * 2.15) - 0.012 * tug + 0.044 * lift;
      rodPivot.position.z += -0.014 * lift;
      deltaEuler.set(
        0.024 * sway - 0.085 * tug + 0.31 * lift,
        0,
        0.022 * Math.sin(time * 0.8) + 0.045 * tug,
        "YXZ"
      );
      deltaQ.setFromEuler(deltaEuler);
      rodPivot.quaternion.copy(baseQuaternion).multiply(deltaQ);
      rodPivot.updateMatrix();
      float.position.y =
        level + 0.008 * Math.sin(time * 3) - 0.044 * tug + 0.16 * lift;
      const age = t < 3.52 ? t - 3 : t < 4.82 ? t - 3.52 : t - 4.82;
      ripple.visible = age >= 0 && age < 1.15;
      ripple.scale.setScalar(0.055 + 0.26 * Math.max(0, age));
      rippleMat.opacity = 0.75 * (1 - T.MathUtils.smoothstep(age, 0, 1.15));
      tipLocal.copy(tipMarker.position).applyMatrix4(rodPivot.matrix);
      direction.subVectors(tipLocal, float.position);
      line.position.lerpVectors(tipLocal, float.position, 0.5);
      line.scale.y = direction.length();
      line.quaternion.setFromUnitVectors(up, direction.normalize());
      return motion;
    },
    dispose() {
      for (const geo of [rodGeo, floatGeo, lineGeo, rippleGeo]) geo.dispose();
      lineMat.dispose();
      rippleMat.dispose();
    },
  };
}
