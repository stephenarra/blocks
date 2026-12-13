import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as T from "three";

const fragment = /* glsl */ `
uniform sampler2D painting, distances;
uniform vec2 pixel, planes;
uniform float dusk, focus;
varying vec2 page;

float distanceAt(vec2 p) {
  float z = texture2D(distances,p).r;
  return planes.x*planes.y / (planes.y - z*(planes.y-planes.x));
}

float paper(vec2 p) {
  vec3 h = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  h += dot(h,h.yzx+33.33);
  return fract((h.x+h.y)*h.z);
}

void main(){
  vec2 uv = page;
  float z = distanceAt(uv);
  float sky = step(planes.y*.98,z);
  float farWash = smoothstep(focus*.98,focus*2.9,z);
  vec2 dx = vec2(pixel.x,0.);
  vec2 dy = vec2(0.,pixel.y);
  vec3 c = texture2D(painting,uv).rgb;
  vec3 l = texture2D(painting,uv-dx).rgb;
  vec3 r = texture2D(painting,uv+dx).rgb;
  vec3 a = texture2D(painting,uv-dy).rgb;
  vec3 b = texture2D(painting,uv+dy).rgb;
  float left = distanceAt(uv-dx), right = distanceAt(uv+dx);
  float up = distanceAt(uv+dy), down = distanceAt(uv-dy);
  // Suppress smooth slopes and put the stroke on the nearer side of a break.
  float jump = max(left+right-2.*z, up+down-2.*z)/z;
  float contour = smoothstep(.003,.025,jump);
  float seam = smoothstep(.12,.46,length(l-r)+length(a-b));
  float nib = .72+.17*sin(uv.x*80.+sin(uv.y*41.)*4.)+.11*cos(uv.y*98.);
  float ink = max(contour,.52*seam)*nib*(1.-.87*farWash);
  vec3 wash = mix(c,(l+r+a+b)*.25,.42+.39*farWash);
  wash = sqrt(max(wash,vec3(0.)));
  vec3 paperWhite = mix(vec3(1.,.98,.921),vec3(.67,.72,.86),dusk);
  float value = dot(wash,vec3(.26,.63,.11));
  wash = mix(vec3(value),wash,.83);
  wash = mix(wash,paperWhite,.13+.08*value);
  vec3 haze = mix(vec3(.84,.89,.91),vec3(.37,.43,.59),dusk);
  wash = mix(wash,haze,farWash*(1.-sky)*.77);
  vec3 skyColor = mix(vec3(.99,.963,.89),vec3(.68,.82,.91),smoothstep(.45,1.,uv.y));
  skyColor = mix(skyColor,mix(vec3(.82,.63,.56),vec3(.20,.26,.46),smoothstep(.45,1.,uv.y)),dusk);
  wash = mix(wash,skyColor+(c.r-c.g)*.12+(c.r-.82)*.24,sky);
  vec3 pen = mix(vec3(.20,.153,.135),vec3(.12,.105,.17),dusk);
  wash = mix(wash,pen,ink*.91);
  float grain = paper(gl_FragCoord.xy)-.5;
  gl_FragColor=vec4(wash+grain*.036,1.);
}`;

export function StoryIllustration({ dusk }: { dusk: boolean }) {
  const pass = useMemo(() => {
    const target = new T.WebGLRenderTarget(1, 1, {
      depthTexture: new T.DepthTexture(1, 1),
    });
    const uniforms = {
      painting: { value: target.texture },
      distances: { value: target.depthTexture },
      pixel: { value: new T.Vector2() },
      planes: { value: new T.Vector2() },
      dusk: { value: 0 },
      focus: { value: 3 },
    };
    const mat = new T.ShaderMaterial({
      uniforms,
      fragmentShader: fragment,
      depthWrite: false,
      depthTest: false,
      vertexShader:
        "varying vec2 page; void main(){ page=uv; gl_Position=vec4(position.xy,0.,1.); }",
    });
    const quad = new T.Mesh(new T.PlaneGeometry(2, 2), mat);
    const scene = new T.Scene();
    scene.add(quad);
    return {
      target,
      scene,
      quad,
      uniforms,
      eye: new T.OrthographicCamera(-1, 1, 1, -1, 0, 1),
    };
  }, []);
  useEffect(
    () => () => {
      pass.target.dispose();
      pass.quad.geometry.dispose();
      pass.quad.material.dispose();
    },
    [pass]
  );
  useFrame(({ gl, camera, scene, controls }) => {
    const { target, uniforms } = pass;
    const { width, height } = gl.domElement;
    const scale = Math.min(1, 1600 / Math.max(width, height));
    target.setSize(
      Math.max(1, Math.round(width * scale)),
      Math.max(1, Math.round(height * scale))
    );
    uniforms.pixel.value.set(1 / target.width, 1 / target.height);
    uniforms.planes.value.set(camera.near, camera.far);
    uniforms.dusk.value = dusk ? 1 : 0;
    if (
      controls &&
      "target" in controls &&
      controls.target instanceof T.Vector3
    )
      uniforms.focus.value = camera.position.distanceTo(controls.target);
    gl.setRenderTarget(target);
    gl.render(scene, camera);
    gl.setRenderTarget(null);
    gl.render(pass.scene, pass.eye);
  }, 1);
  return null;
}
