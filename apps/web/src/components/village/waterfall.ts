import * as T from "three";
import { Paint, seeded } from "./crossing/paint";

export const fallDrop = 3.53;

// Parameterise by flight time. Water leaves the lip horizontally, then
// accelerates downwards. Shallow folds break up the sheet when seen edge on.
export function waterfallSheet() {
  const sheet = new T.PlaneGeometry(1, 1, 32, 36);
  const p = sheet.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const t = 0.5 - p.getY(i);
    const fold =
      Math.sin(31 * x + 2 * t) * 0.039 + Math.sin(17 * x - 3 * t) * 0.058;
    const width = 1 - 0.09 * Math.sin(t * Math.PI) + 0.09 * t * t;
    p.setXYZ(
      i,
      x * width,
      -fallDrop * t * t,
      1.32 * t - 0.38 * t * t + fold * t
    );
  }
  sheet.computeVertexNormals();
  return sheet;
}

// Group the pearly beads in scallops at the foot of the fall. Store the
// phase and the height of each splash on every vertex of the same drop.
export function waterfallSpray() {
  const p = new Paint();
  const rand = seeded(7242);
  for (let i = 0; i < 116; i++) {
    const x = rand() * 2 - 1;
    const z = rand() * 0.84 - 0.38;
    const radius = i < 32 ? 0.085 + rand() * 0.23 : 0.012 + rand() * 0.046;
    const bubble = new T.IcosahedronGeometry(radius, i < 32 ? 1 : 0);
    bubble.scale(1, 0.83, 1);
    bubble.translate(x, 0.07 - 0.24 * x * x, z);
    const phase = rand(),
      height = i < 32 ? 0.08 + rand() * 0.19 : 0.24 + rand() * 0.79;
    const data = new Float32Array(bubble.getAttribute("position").count * 3);
    for (let j = 0; j < data.length; j += 3) {
      data[j] = phase;
      data[j + 1] = height;
      data[j + 2] = x;
    }
    bubble.setAttribute("color", new T.BufferAttribute(data, 3));
    p.raw(bubble);
  }
  return p.finish();
}

export const sprayVertex = `
uniform float seconds;
varying float opacity;
varying vec3 wash;
void main(){
  float t = fract(color.r+seconds*(.57+.23*color.g));
  float rise = 4.*t*(1.-t);
  vec3 p = position;
  p.y += rise*color.g;
  p.x += color.b * t * color.g * .53;
  p.z += t * color.g * .37;
  opacity = smoothstep(0.,.18,rise);
  wash = mix(vec3(.66,.75,.84),vec3(1.,.998,.96),smoothstep(-.9,.48,normal.y+.28*color.r));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
}`;

export const sprayFragment = `
uniform float dusk;
varying float opacity;
varying vec3 wash;
void main(){
  gl_FragColor=vec4(wash*mix(vec3(1.),vec3(.58,.66,.86),dusk),opacity*.68);
}`;
