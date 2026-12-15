import * as T from "three";
import { actingPose } from "./critterActing";
import type { CritterPoseInput, CritterRole, CritterTraits } from "./types";

// Packed bind-space millimetres. Half-separation, height, depth, radii,
// lid wash and nose centre. Measure from front and depth passes together.
export const faces = {
  rabbit: [36.5, 591, 68, 10.5, 14, "#977456", 558, 121],
  badger: [38, 678, 85, 8, 9, "#332e2c", 631, 167],
  hedgehog: [45, 595, 163, 9, 11.5, "#816e5e", 559, 221],
  otter: [46, 649, 124, 11, 11, "#927969", 622, 194],
} as const;

export function createFace(traits: CritterTraits, role: CritterRole) {
  const [x, y, z, w, h, lid, ny, nz] = faces[traits.species];
  const expression = new T.Vector4(0, 0, 0, 0);
  const uniforms = {
    uExpression: { value: expression },
    uEye: { value: new T.Vector3(x, y, z) },
    uLid: { value: new T.Color(lid) },
    uFeatures: { value: new T.Vector4(w, h, ny, nz) },
  };
  return {
    uniforms,
    update(input: CritterPoseInput) {
      const t = input.time;
      // The eyes acquire the subject just before the chin follows it.
      const focus = actingPose({ ...input, time: t + 0.135 }, role, traits);
      const cycle = 3.45 + traits.quirkPeriod * 0.23;
      const clock =
        role === "fisher"
          ? (t + 1.45 + traits.phaseOffset * 0.12) % 4.5
          : (t + traits.phaseOffset * 0.43) % cycle;
      const blink = (start: number) => {
        const d = clock - start;
        const u = T.MathUtils.clamp(
          Math.min(d / 0.065, (0.225 - d) / 0.12),
          0,
          1
        );
        return u * u * (3 - 2 * u);
      };
      const fishing = role === "fisher";
      const bite = t % 9;
      const locked = fishing && bite > 2.75 && bite < 4.55;
      const close = locked
        ? 0
        : Math.max(
            blink(2.92),
            traits.species === "rabbit" ? blink(3.23) * 0.86 : 0
          );
      const sniff = (t + traits.phaseOffset * 0.4) % 3.8;
      const twitch = (at: number) => Math.exp(-(((sniff - at) / 0.082) ** 2));
      const nose =
        (traits.species === "rabbit" ? 2.8 : 1.35) *
        (twitch(1.12) + 0.72 * twitch(1.38));
      return expression.set(
        T.MathUtils.clamp(focus.yaw * 1.25, -0.48, 0.48),
        T.MathUtils.clamp(
          -focus.pitch * 1.65 - (fishing ? 0.18 : 0),
          -0.42,
          0.38
        ),
        close,
        nose
      );
    },
  };
}

// Paint on the original skinned surface. Depth rejects the back of the head.
// Both eyes use the same horizontal gaze, while the lid arcs mirror.
export const faceFragment = `
#ifdef CRITTER_FACE
  varying vec3 vFace;
  uniform vec4 uExpression, uFeatures;
  uniform vec3 uEye, uLid;
  vec3 animateEyes(vec3 pigment) {
    vec3 delta = vec3(abs(vFace.x),vFace.yz)-uEye;
    vec2 p = vec2(sign(vFace.x)*delta.x,delta.y)/uFeatures.xy;
    float r = length(p);
    if(abs(delta.z)>32. || r>1.65) return pigment;
    float closeAmount = uExpression.z;
    float arc = -.16 + .25*p.x*p.x;
    float seam = abs(p.y-arc);
    float lid = smoothstep(.0,.15,closeAmount) *
      smoothstep(0.,.18,seam+.17-1.34*(1.-closeAmount));
    vec2 pupil = p-uExpression.xy;
    float iris = 1.-smoothstep(.62,.92,length(pupil));
    vec3 ink = mix(vec3(.009,.005,.004),vec3(.088,.039,.014),smoothstep(.38,.88,length(pupil)));
    vec3 eye = mix(pigment,ink,iris);
    float glint = 1.-smoothstep(.09,.23,length(pupil-vec2(-.19,.24)));
    eye = mix(eye,vec3(.96,.85,.66),glint*.94);
    vec3 fur = uLid*(.87+.14*p.y) + pigment*.12;
    float stroke = (1.-smoothstep(.045,.123,seam))*(1.-smoothstep(.72,1.08,abs(p.x)));
    fur = mix(fur,vec3(.009,.005,.004),stroke);
    float mask = (1.-smoothstep(1.02,1.59,r))*(1.-smoothstep(23.,32.,abs(delta.z)));
    return mix(pigment,mix(eye,fur,lid),mask);
  }
#endif
`;
