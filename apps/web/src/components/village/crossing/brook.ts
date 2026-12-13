import * as T from "three";
import { crossingPoint, type CrossingRoute } from "@blocks/core";
import { Paint, type Point, seeded, sheet, tau } from "./paint";

export const riverY = -0.32;
export const halfSpan = 1.55;
export function deck(x: number) {
  return Math.abs(x) >= halfSpan
    ? 0
    : 0.55 * Math.cos((Math.PI * x) / (2 * halfSpan));
}

export function bridgeGeometry() {
  const p = new Paint();
  const random = seeded(871);
  // The stepped outer stones and the arch soffit share each radial joint.
  const n = 17;
  const joint = (i: number, outer: boolean): [number, number] => {
    const a = (i / n) * Math.PI;
    const x = ((i / n) * 2 - 1) * halfSpan;
    return outer
      ? [x, deck(x) - 0.035]
      : [-1.08 * Math.cos(a), -0.58 + 0.902 * Math.sin(a)];
  };
  for (let i = 0; i < n; i++) {
    const a = joint(i, false),
      b = joint(i + 1, false),
      c = joint(i + 1, true),
      d = joint(i, true);
    const shape = new T.Shape();
    shape.moveTo(...a);
    shape.lineTo(...b);
    shape.lineTo(...c);
    shape.lineTo(...d);
    shape.closePath();
    const len = 0.92 + random() * 0.035;
    const color = ["#ba9671", "#d2b38d", "#c2a883", "#dec399", "#bd9c80"][
      Math.floor(random() * 5)
    ]!;
    p.add(
      new T.ExtrudeGeometry(shape, {
        depth: len,
        bevelEnabled: true,
        bevelSegments: 1,
        bevelThickness: 0.012,
        bevelSize: 0.004,
      }),
      color,
      [0, 0, -len / 2]
    );
    const slope = Math.atan2(c[1] - d[1], c[0] - d[0]);
    const x = (c[0] + d[0]) / 2;
    const deckCol = ["#e3cca1", "#d4bb91", "#c9b392", "#e8d3ab"][i % 4]!;
    p.box(
      deckCol,
      [x, deck(x) - 0.035, 0],
      [Math.hypot(c[0] - d[0], c[1] - d[1]) + 0.006, 0.068, 0.99],
      [0, 0, slope],
      0.012
    );
    for (const side of [-1, 1]) {
      const z = side * (len / 2 + 0.016);
      p.rod("#674e3e", [d[0], d[1], z], [a[0], a[1], z], 0.011);
      p.rod("#624737", [a[0], a[1], z], [b[0], b[1], z], 0.013);
      p.box(
        i % 3 === 0 ? "#c3a57d" : i % 2 === 0 ? "#dec298" : "#d0b58d",
        [x, deck(x) + 0.036, side * 0.46],
        [0.19, 0.095 + random() * 0.02, 0.126],
        [0.02, 0, slope],
        0.016
      );
      for (let j = 0; j < 3; j++) {
        const t = 0.1 + random() * 0.7;
        const xx = a[0] + (d[0] - a[0]) * t + 0.038;
        const yy = a[1] + (d[1] - a[1]) * t;
        p.rod(
          "#87684b",
          [xx, yy, z],
          [xx + 0.014, yy + 0.02 + random() * 0.027, z],
          0.0028
        );
      }
      if (i < 4 || i > 12)
        p.oval(
          "#889357",
          [x, deck(x) + 0.074, z],
          [0.095, 0.032, 0.062],
          undefined,
          7
        );
    }
  }
  return p.finish();
}

export function riverCenter(z: number) {
  return (
    Math.sin(z * 1.08) * 0.075 +
    Math.sin(z * 1.3) * Math.max(Math.abs(z) - 2, 0) * 0.32
  );
}

function edge(z: number, side: number) {
  return (
    riverCenter(z) +
    side * (0.92 + 0.052 * Math.sin(4 * z + side) + 0.055 * Math.sin(2.11 * z))
  );
}
function bankY(x: number, z: number) {
  const dist = Math.abs(x - riverCenter(z));
  return (
    -0.52 * (1 - T.MathUtils.smoothstep(dist, 0.72, 1.32)) +
    T.MathUtils.smoothstep(dist, 3.85, 6.2) *
      (0.32 + 0.18 * Math.sin(z * 1.58 + x)) +
    T.MathUtils.smoothstep(-z, 2.6, 4.6) *
      (0.4 + 0.13 * Math.sin(x * 2)) *
      T.MathUtils.smoothstep(dist, 0.93, 1.76)
  );
}

export function meadowGeometry() {
  const p = new Paint();
  const random = seeded(301);
  for (const side of [-1, 1]) {
    const top = (u: number, v: number): Point => {
      const z = (v - 0.5) * 10;
      const start = edge(z, side) - side * 0.32;
      const end =
        side *
        (1.43 +
          5.6 * Math.pow(Math.max(0, 1 - (z / 5) ** 2), 0.45) +
          0.06 * Math.sin(z * 6));
      const x = start + (end - start) * u;
      return [x, bankY(x, z), z];
    };
    const surface = sheet(84, 120, top);
    p.add(surface, "#bac677");
    p.add(
      sheet(120, 9, (s, t) => {
        const [x, y, z] = top(1, s);
        return [x * (1 - t * 0.13), y - t * 1.15, z * (1 - t * 0.13)];
      }),
      "#ab906c"
    );
    // Dry-brushed tufts and stones collect at the water, leaving the lawn quiet.
    for (let i = 0; i < 76; i++) {
      const z = random() * 9.35 - 4.675;
      const x = edge(z, side) + side * (random() * 0.39 - 0.12);
      const y = bankY(x, z);
      const r = random() * 0.105 + 0.033;
      p.oval(
        ["#ad9b7d", "#938471", "#d8c6a6", "#889264"][i % 4]!,
        [x, Math.max(riverY - 0.04, y), z],
        [r * 1.32, r, r],
        [0, random(), 0.24],
        7
      );
    }
    for (let i = 0; i < 32; i++) {
      const [x, , z] = top(0.07 + random() * 0.85, 0.09 + random() * 0.82);
      if (Math.abs(z) < 1.98 && Math.abs(x) < 4.15) continue;
      for (let j = 0; j < 11; j++) {
        const xx = x + random() * 0.38 - 0.19;
        const zz = z + random() * 0.4 - 0.2;
        const yy = bankY(xx, zz);
        p.rod(
          j % 2 ? "#7a944f" : "#98ab52",
          [xx, yy - 0.025, zz],
          [
            xx + (random() - 0.5) * 0.093,
            yy + 0.05 + random() * 0.132,
            zz + 0.035,
          ],
          0.015,
          0.001,
          4
        );
        if (j % 3 === 0) {
          const h = yy + 0.098 + random() * 0.11;
          p.rod("#849442", [xx, yy - 0.025, zz], [xx, h, zz], 0.005);
          for (let k = 0; k < 5; k++) {
            const a = (tau * k) / 5;
            p.oval(
              i % 3 === 0 ? "#f4b842" : "#fff5d6",
              [xx + 0.029 * Math.cos(a), h + 0.006, zz + 0.029 * Math.sin(a)],
              [0.025, 0.013, 0.019],
              [0, -a, 0],
              5
            );
          }
          p.oval(
            "#d88e20",
            [xx, h + 0.016, zz],
            [0.017, 0.016, 0.017],
            undefined,
            5
          );
        }
      }
    }
  }
  // A spring hides the far end of the channel from low cameras.
  for (let i = 0; i < 17; i++) {
    const x = (i - 8) * 0.194;
    p.oval(
      i % 2 ? "#8d9667" : "#9e967d",
      [x, -0.21, -4.78 + random() * 0.22],
      [0.42, 0.36 + random() * 0.44, 0.33],
      [0, random(), 0.14],
      8
    );
  }
  const geo = p.finish();
  const pos = geo.getAttribute("position"),
    colors = geo.getAttribute("color");
  const c = new T.Color(),
    green = new T.Color("#bac677"),
    sage = new T.Color("#849f65"),
    sun = new T.Color("#d6ce89");
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(colors.getX(i) - green.r) > 0.00001) continue;
    const x = pos.getX(i),
      z = pos.getZ(i);
    const wash =
      0.49 +
      0.18 * Math.sin(x * 3 + z * 0.8) +
      0.19 * Math.sin(2.9 * z - x * 0.87) +
      0.12 * Math.sin(6 * x + z * 4);
    c.copy(sage)
      .lerp(sun, wash)
      .multiplyScalar(
        1 - 0.2 * (1 - T.MathUtils.smoothstep(Math.abs(x), 1, 1.5))
      );
    colors.setXYZ(i, c.r, c.g, c.b);
  }
  return geo;
}

export function lane(route: CrossingRoute | null) {
  const z = route ? crossingPoint({ gx: 8, gz: route.row }).z : 0;
  const east = [new T.Vector3(halfSpan, 0, z), new T.Vector3(1.88, 0, z)];
  if (route) {
    for (const coord of route.path.filter((c) => c.gx === 10 && c.gz > 10)) {
      const pt = crossingPoint(coord);
      east.push(new T.Vector3(2.8 + 0.24 * Math.cos(pt.z), 0, pt.z - 0.38));
    }
  } else east.push(new T.Vector3(2.9, 0, -0.38));
  east.push(new T.Vector3(3.6, 0, -1.5));
  const right = new T.CatmullRomCurve3(east);
  const left = new T.CatmullRomCurve3([
    new T.Vector3(-halfSpan, 0, z),
    new T.Vector3(-1.94, 0, z),
    new T.Vector3(-3.27, 0, z * 0.33 + 0.19),
    new T.Vector3(-4.82, 0, 1.62),
    new T.Vector3(-5.3, 0, 2.3),
  ]);
  const p = new Paint();
  const random = seeded(711);
  for (const curve of [left, right]) {
    p.add(
      sheet(52, 4, (u, v) => {
        const a = curve.getPointAt(u),
          t = curve.getTangentAt(u);
        const taper =
          curve === left
            ? 0.06 + 0.94 * (1 - T.MathUtils.smoothstep(u, 0.79, 1))
            : 1;
        const w =
          taper *
          (v - 0.5) *
          (0.71 + 0.046 * Math.sin(26 * u) + 0.018 * Math.sin(u * 79));
        const x = a.x - t.z * w,
          zz = a.z + t.x * w;
        return [x, bankY(x, zz) + 0.012, zz];
      }),
      "#e8cf9f"
    );
    for (let j = 0; j < 57; j++) {
      const u = random() * (curve === left ? 0.89 : 1),
        a = curve.getPointAt(u),
        t = curve.getTangentAt(u);
      const w = (random() - 0.5) * 0.95;
      const x = a.x - t.z * w,
        zz = a.z + t.x * w;
      p.oval(
        j % 3 === 0 ? "#caa978" : "#eddcbb",
        [x, bankY(x, zz) + 0.018, zz],
        [random() * 0.062 + 0.009, 0.009, 0.026],
        [0, random() * tau, 0],
        6
      );
    }
  }
  return { z, right, geometry: p.finish() };
}

export function runningWater() {
  const material = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: {
      time: { value: 0 },
      dusk: { value: 0 },
      glow: { value: new T.Vector2() },
    },
    vertexShader: `varying vec3 vPos;
      void main(){vPos=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec3 vPos;uniform float time;uniform float dusk;uniform vec2 glow;
      void main(){
        vec2 p=vPos.xz;
        float ripple=sin(p.y*27.-time*1.4+sin(p.x*6.+time*.38)*1.8)+.55*sin(p.y*51.-time*2.+p.x*4.);
        ripple+=.32*sin(p.y*187.+p.x*11.+sin(p.x*33.)-time*3.);
        float lit=smoothstep(1.,1.54,ripple);
        vec3 base=mix(vec3(.045,.15,.205),vec3(.22,.38,.43),.54+.09*ripple+.25*sin(p.y*3.+p.x));
        base*=mix(vec3(1.),vec3(.21,.31,.51),dusk);
        float streak=exp(-abs(p.x-glow.x)*4.-abs(p.y-glow.y-.92)*1.25);
        base+=vec3(.29,.32,.31)*lit*.33+vec3(1.,.55,.16)*streak*(.12+lit*1.7);
        gl_FragColor=vec4(base,1.);
        #include <colorspace_fragment>
      }`,
  });
  return new T.Mesh(
    sheet(2, 90, (u, v) => {
      const z = (v - 0.5) * 10;
      return [riverCenter(z) + (u - 0.5) * 2.33, riverY, z];
    }),
    material
  );
}
