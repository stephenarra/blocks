import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export type Point = [number, number, number];
export const ink = "#50372f";
export const cream = "#fff2cd";
export const tau = 2 * Math.PI;
export function seeded(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// Bake the brush marks together with the form. Each independently moving
// piece costs a single draw, regardless of the number of seams or whiskers.
export class Paint {
  private parts: T.BufferGeometry[] = [];
  add(
    shape: T.BufferGeometry,
    tint: string,
    at: Point = [0, 0, 0],
    angles: Point = [0, 0, 0]
  ) {
    const g = shape.index ? shape.toNonIndexed() : shape;
    g.deleteAttribute("uv");
    if (!g.getAttribute("normal")) g.computeVertexNormals();
    g.applyQuaternion(new T.Quaternion().setFromEuler(new T.Euler(...angles)));
    g.translate(...at);
    const n = g.getAttribute("position").count;
    const colors = new Float32Array(n * 3);
    const c = new T.Color(tint);
    for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
    g.setAttribute("color", new T.BufferAttribute(colors, 3));
    this.parts.push(g);
  }
  raw(shape: T.BufferGeometry) {
    const g = shape.index ? shape.toNonIndexed() : shape;
    g.deleteAttribute("uv");
    if (!g.getAttribute("normal")) g.computeVertexNormals();
    this.parts.push(g);
  }
  oval(tint: string, at: Point, size: Point, angles?: Point, segments = 14) {
    this.add(
      new T.SphereGeometry(
        1,
        segments,
        Math.max(5, Math.ceil(segments * 0.75))
      ).scale(...size),
      tint,
      at,
      angles
    );
  }
  box(tint: string, at: Point, size: Point, angles?: Point, bevel = 0) {
    this.add(
      bevel
        ? new RoundedBoxGeometry(...size, 1, bevel)
        : new T.BoxGeometry(...size),
      tint,
      at,
      angles
    );
  }
  rod(
    tint: string,
    a: Point,
    b: Point,
    radius: number,
    tip = radius,
    sides = 8
  ) {
    const start = new T.Vector3(...a);
    const axis = new T.Vector3(...b).sub(start);
    const center = start.addScaledVector(axis, 0.5);
    const g = new T.CylinderGeometry(tip, radius, axis.length(), sides);
    g.applyQuaternion(
      new T.Quaternion().setFromUnitVectors(
        new T.Vector3(0, 1, 0),
        axis.normalize()
      )
    );
    this.add(g, tint, center.toArray());
  }
  line(tint: string, points: Point[], width: number, steps = 10) {
    const path = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)));
    this.add(new T.TubeGeometry(path, steps, width, 5), tint);
  }
  finish() {
    const merged = mergeGeometries(this.parts);
    this.parts.length = 0;
    if (!merged) throw new Error("Cannot combine crossing meshes");
    return merged;
  }
}

export function wash() {
  const material = new T.MeshLambertMaterial({
    vertexColors: true,
    side: T.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying vec3 vPaint;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvPaint = position;"
      );
    shader.fragmentShader =
      "varying vec3 vPaint;\n" +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
      float edge = abs(dot(normalize(vViewPosition),normal));
      float tooth = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711,.00584)))) - .5;
      vec2 paper = vPaint.xy + vPaint.z * vec2(.71,.39);
      float brush = sin(paper.x * 47. + sin(paper.y * 52.)) * sin(paper.y * 39. + sin(paper.x*27.));
      float fibers = sin(paper.x*419. + paper.y*133. + 3.*brush);
      float fine = 1. - smoothstep(.002,.009,length(fwidth(paper)));
      outgoingLight *= 1. + tooth * .15 + brush * .055 + fibers * .028 * fine;
      outgoingLight += vec3(.027,.031,.046) * (1.-min(1.,length(outgoingLight)));
      outgoingLight = mix(vec3(.068,.037,.027),outgoingLight, .12 + .88*smoothstep(.04,.32,edge));
      #include <opaque_fragment>
    `
      );
  };
  return material;
}

// A fine, tapered silhouette confined to the residents. Expanding in clip
// space keeps the line readable on a phone without inking every grass blade.
export function outline(roots: T.Group[]) {
  const nib = new T.ShaderMaterial({
    side: T.BackSide,
    uniforms: { pixel: { value: new T.Vector2() } },
    vertexShader: `uniform vec2 pixel;
      void main(){
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(position,1.);
        vec3 n=normalize(normalMatrix*normal);
        float width=(1.06-.38*n.y)*clamp(5./clip.w,.38,1.);
        clip.xy+=n.xy*pixel*width*clip.w;
        clip.z+=.00004*clip.w;
        gl_Position=clip;
      }`,
    fragmentShader: `void main(){
      gl_FragColor=vec4(.055,.03,.022,1.);
      #include <colorspace_fragment>
    }`,
  });
  const meshes: T.Mesh[] = [];
  for (const root of roots)
    root.traverse((m) => {
      if (m instanceof T.Mesh) meshes.push(m);
    });
  for (const m of meshes) m.add(new T.Mesh(m.geometry, nib));
  return (width: number, height: number) =>
    nib.uniforms.pixel!.value.set(2 / width, 2 / height);
}

export function sheet(
  nx: number,
  ny: number,
  point: (s: number, t: number) => Point
) {
  const g = new T.PlaneGeometry(1, 1, nx, ny);
  const attr = g.getAttribute("position");
  for (let i = 0; i < attr.count; i++)
    attr.setXYZ(
      i,
      ...point((i % (nx + 1)) / nx, Math.floor(i / (nx + 1)) / ny)
    );
  g.computeVertexNormals();
  return g;
}
