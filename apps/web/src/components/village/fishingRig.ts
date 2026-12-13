import * as T from "three";
import { Paint } from "./crossing/paint";
import { castDistance, fisherScale } from "./waterfront";

// Local +Z faces the channel. Keep the float independent of the rod's rotation.
export function fishingRig(root: T.Group, material: T.Material, drop: number) {
  const pole = new Paint();
  pole.line(
    "#b89a64",
    [
      [0, 0, 0],
      [0, 0.28, 0.36],
      [0, 0.48, 0.72],
      [0, 0.54, 1.02],
    ],
    0.012,
    10
  );
  pole.rod("#735538", [0, -0.06, -0.08], [0, 0.04, 0.05], 0.018, 0.016, 6);
  const rod = new T.Mesh(pole.finish(), material);
  rod.position.set(0.04, 0.37, 0.24);
  const paint = new Paint();
  paint.oval("#cd513d", [0, 0.018, 0], [0.035, 0.046, 0.035], undefined, 8);
  paint.oval("#fff7de", [0, -0.009, 0], [0.036, 0.022, 0.036], undefined, 8);
  const float = new T.Mesh(paint.finish(), material);
  float.name = "brook-float";
  const level = -drop / fisherScale;
  float.position.set(0, level, castDistance / fisherScale);

  const line = new T.Mesh(
    new T.CylinderGeometry(0.004, 0.004, 1, 5),
    new T.MeshBasicMaterial({ color: "#8a7959" })
  );
  const ripple = new T.Mesh(
    new T.RingGeometry(0.95, 1, 36, 1, 0.12, 5.8).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({
      color: "#fff8dc",
      transparent: true,
      depthWrite: false,
    })
  );
  ripple.name = "float-ripple";
  ripple.position.copy(float.position);
  ripple.position.y += 0.012;
  for (const part of [rod, line, float, ripple]) {
    part.raycast = () => null;
    root.add(part);
  }
  const tip = new T.Vector3(),
    direction = new T.Vector3(),
    up = new T.Vector3(0, 1, 0);
  return {
    update(time: number, head: T.Object3D) {
      // A pair of nibbles, a short lift, then let the line settle.
      const t = T.MathUtils.euclideanModulo(time, 9);
      const pulse = (center: number, width: number) =>
        Math.exp(-(((t - center) / width) ** 2));
      const tug = pulse(3, 0.12) + pulse(3.52, 0.19);
      const lift = pulse(4.12, 0.46);
      head.rotation.x = 0.06 + 0.12 * tug - 0.1 * lift;
      head.rotation.y = 0.12 * Math.sin(time * 0.65) * (1 - lift);
      rod.rotation.x = 0.028 * Math.sin(time * 1.45) + 0.09 * tug - 0.36 * lift;
      float.position.y =
        level + 0.008 * Math.sin(time * 3) - 0.046 * tug + 0.17 * lift;
      const age = t < 3.52 ? t - 3 : t < 4.82 ? t - 3.52 : t - 4.82;
      ripple.visible = age >= 0 && age < 1.15;
      ripple.scale.setScalar(0.055 + 0.26 * Math.max(0, age));
      ripple.material.opacity =
        0.75 * (1 - T.MathUtils.smoothstep(age, 0, 1.15));
      tip.set(0, 0.54, 1.02).applyQuaternion(rod.quaternion).add(rod.position);
      direction.subVectors(tip, float.position);
      line.position.lerpVectors(tip, float.position, 0.5);
      line.scale.y = direction.length();
      line.quaternion.setFromUnitVectors(up, direction.normalize());
    },
    dispose() {
      for (const mesh of [rod, line, float, ripple]) mesh.geometry.dispose();
      line.material.dispose();
      ripple.material.dispose();
    },
  };
}
