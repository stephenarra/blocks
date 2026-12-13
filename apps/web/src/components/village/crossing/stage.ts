import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  crossingBeat,
  type CrossingRoute,
  type CrossingRow,
} from "@blocks/core";
import { sampleVillageWind } from "../villageWind";
import { villageAudio } from "../villageAudio";
import { resident, parcelGeometry } from "./residents";
import { outline, wash } from "./paint";
import { cottage, fence, willow } from "./willow";
import {
  bridgeGeometry,
  deck,
  halfSpan,
  lane,
  meadowGeometry,
  riverCenter,
  riverY,
  runningWater,
} from "./brook";

export interface StageSettings {
  route: CrossingRoute | null;
  close: boolean;
  dusk: boolean;
  paused: boolean;
  replay: number;
}
export type Moment =
  | "waiting"
  | "walking"
  | "greeting"
  | "homeward"
  | "delivered";

export function createStage(
  canvas: HTMLCanvasElement,
  choose: (row: CrossingRow) => void,
  report: (beat: Moment) => void
) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const renderer = new T.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(36, 1, 0.045, 65);
  camera.position.set(0, 6, 10);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.minDistance = 2.4;
  controls.maxDistance = 32;
  controls.minPolarAngle = 0.34;
  controls.maxPolarAngle = 1.48;
  controls.rotateSpeed = 0.53;
  const paint = wash();
  const place = (geo: T.BufferGeometry, x = 0, y = 0, z = 0) => {
    const m = new T.Mesh(geo, paint);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    return m;
  };
  const sun = new T.DirectionalLight("#ffe2b6", 2.07);
  sun.position.set(-4, 7, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, {
    left: -7,
    right: 7,
    top: 6,
    bottom: -6,
    near: 0.1,
    far: 24,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.014;
  sun.shadow.bias = -0.0003;
  sun.shadow.radius = 2;
  const sky = new T.HemisphereLight("#fff8ee", "#d3ab8d", 1.72);
  const hearth = new T.PointLight("#ffb14c", 0.8, 2.45);
  hearth.position.set(3.53, 1.12, -0.86);
  scene.add(sun, sky, hearth);
  place(meadowGeometry()).castShadow = false;
  const water = runningWater();
  scene.add(water);
  const house = place(cottage(), 3.6, 0.012, -2.56);
  house.rotation.y = -0.12;
  const tree = willow();
  place(tree.trunk, 4.98, 0, -2.15);
  const crown = place(tree.crown, 4.98, 0, -2.15);
  place(fence());
  const secondTree = place(tree.trunk, -4.68, -0.01, -2.84);
  const secondCrown = place(tree.crown, -4.68, -0.01, -2.84);
  secondTree.scale.setScalar(0.76);
  secondCrown.scale.setScalar(0.76);
  const mouse = resident(false, paint),
    rabbit = resident(true, paint);
  scene.add(rabbit.root, mouse.root);
  const resizeInk = outline([rabbit.root, mouse.root]);
  const gift = place(parcelGeometry(), 3.43, 0.2, -1.44);
  gift.scale.setScalar(0.78);
  const leaf = place(
    new T.SphereGeometry(0.07, 8, 5).scale(1, 0.11, 0.52),
    0,
    riverY + 0.016,
    0
  );
  leaf.material = new T.MeshLambertMaterial({ color: "#d89132" });
  const bridge = place(bridgeGeometry());
  const preview = new T.Mesh(
    bridge.geometry,
    new T.MeshBasicMaterial({
      color: "#fff2ca",
      transparent: true,
      opacity: 0.43,
      depthWrite: false,
    })
  );
  preview.visible = false;
  scene.add(preview);

  const smoke = new T.InstancedMesh(
    new T.SphereGeometry(1, 8, 6),
    new T.MeshBasicMaterial({
      color: "#fff3db",
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    }),
    7
  );
  smoke.frustumCulled = false;
  scene.add(smoke);
  const puff = new T.Object3D();
  let road = lane(null);
  const roads = new Map([[0, road]]);
  const path = place(road.geometry);
  path.castShadow = false;
  let settings: StageSettings = {
    close: false,
    dusk: false,
    paused: false,
    route: null,
    replay: 0,
  };
  let time = 0,
    elapsed = 0,
    dusk = 0;
  let moment: Moment = "waiting";
  const aim = new T.Vector3(),
    end = new T.Vector3();
  let framing = true;
  let follow = false;
  let manual = false;
  function frame(jump = false) {
    manual = false;
    follow = settings.close && !reduced.matches;
    const narrow = camera.aspect < 0.9;
    const z = road.z;
    if (settings.close) {
      aim.set(0, 0.77, z);
      end.set(-0.74, 1.57, z + (narrow ? 5.32 : 4.2));
    } else {
      aim.set(0, 0.38, -0.12);
      end.set(-1.3, narrow ? 11.9 : 7.6, narrow ? 14.8 : 10.3);
    }
    framing = true;
    if (jump || reduced.matches) {
      controls.target.copy(aim);
      camera.position.copy(end);
      controls.update();
      framing = false;
    }
  }
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    renderer.setSize(w, h, false);
    resizeInk(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    frame(true);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  controls.addEventListener("start", () => {
    manual = true;
    framing = false;
    follow = false;
  });
  const pointer = new T.Vector2(),
    ray = new T.Raycaster(),
    hit = new T.Vector3();
  const plane = new T.Plane(new T.Vector3(0, 1, 0), 0);
  let drawing: number | null = null;
  function pick(e: PointerEvent) {
    const r = canvas.getBoundingClientRect();
    pointer.set(
      (2 * (e.clientX - r.left)) / r.width - 1,
      1 - (2 * (e.clientY - r.top)) / r.height
    );
    ray.setFromCamera(pointer, camera);
    if (
      !ray.ray.intersectPlane(plane, hit) ||
      Math.abs(hit.x) > 2.33 ||
      Math.abs(hit.z) > 2.24
    )
      return null;
    const row: CrossingRow = hit.z < -0.75 ? 10 : hit.z > 0.75 ? 12 : 11;
    return row;
  }
  function down(e: PointerEvent) {
    if (drawing !== null) {
      cancel();
      return;
    }
    if (settings.close || !e.isPrimary || e.button !== 0 || pick(e) === null)
      return;
    drawing = e.pointerId;
    canvas.setPointerCapture(e.pointerId);
    controls.enabled = false;
    move(e);
  }
  function move(e: PointerEvent) {
    if (settings.close || (!e.isPrimary && drawing === null)) return;
    const row = pick(e);
    preview.visible =
      row !== null &&
      row !== settings.route?.row &&
      (drawing !== null || !e.buttons);
    if (row !== null) preview.position.z = (row - 11) * 1.5;
    canvas.style.cursor = preview.visible ? "pointer" : "grab";
  }
  function cancel() {
    drawing = null;
    controls.enabled = true;
    preview.visible = false;
  }
  function up(e: PointerEvent) {
    if (drawing !== e.pointerId) return;
    const row = pick(e);
    cancel();
    if (row !== null && row !== settings.route?.row) choose(row);
  }
  const leave = () => {
    if (drawing === null) preview.visible = false;
  };
  canvas.addEventListener("pointerdown", down, true);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", cancel);
  canvas.addEventListener("pointerleave", leave);

  function set(next: StageSettings) {
    const changed =
      settings.route !== next.route || settings.replay !== next.replay;
    const refocus = settings.close !== next.close || (changed && next.close);
    settings = next;
    preview.visible = false;
    if (changed) {
      elapsed = 0;
      const key = next.route?.row ?? 0;
      road = roads.get(key) ?? lane(next.route);
      roads.set(key, road);
      path.geometry = road.geometry;
      bridge.position.z = road.z;
    }
    if (refocus) frame();
  }
  const lantern = new T.Vector3();
  const daySky = new T.Color("#fff8ee"),
    evening = new T.Color("#9fbcf6");
  const daySun = new T.Color("#ffe2b6"),
    moon = new T.Color("#bad1ff");
  const rightPoint = new T.Vector3(),
    tangent = new T.Vector3();
  function walk(
    actor: ReturnType<typeof resident>,
    distance: number,
    facing: number,
    dip: number
  ) {
    let x = distance,
      z = road.z;
    let yaw = facing;
    const travel = Math.max(0, distance - halfSpan);
    const len = road.right.getLength();
    const t = Math.min(1, travel / len);
    if (distance > halfSpan) {
      road.right.getPointAt(t, rightPoint);
      road.right.getTangentAt(t, tangent);
      x = rightPoint.x;
      z = rightPoint.z;
      if (facing > 0) yaw = Math.atan2(tangent.x, tangent.z);
    }
    const arrived = travel >= len;
    // Step to the side of the threshold to make room for the parcel.
    if (actor === rabbit && travel > len - 0.38) {
      const aside = T.MathUtils.smoothstep(travel, len - 0.38, len + 0.45);
      x += 0.51 * aside;
      z += 0.22 * aside;
      yaw = T.MathUtils.lerp(yaw, -Math.PI * 0.43, aside);
    }
    const moving =
      !!settings.route &&
      !arrived &&
      ((elapsed > 0.8 && elapsed < 3.8) ||
        elapsed > (actor === rabbit ? 7.5 : 8));
    const step =
      actor === mouse
        ? T.MathUtils.smoothstep(travel, len - 0.22, len) * 0.098
        : 0;
    actor.root.position.set(x, 0.01 + deck(distance) + step, z);
    actor.root.rotation.y = yaw;
    const slope =
      ((deck(distance + 0.035) - deck(distance - 0.035)) / 0.07) *
      Math.sin(yaw);
    actor.pose(
      time,
      actor === rabbit && facing < 0 ? -distance : distance,
      moving,
      dip,
      reduced.matches,
      slope
    );
    return arrived;
  }
  let last = performance.now(),
    id = 0;
  function tick(now: number) {
    const dt = Math.min(0.08, (now - last) * 0.001);
    last = now;
    if (!settings.paused) {
      time += dt;
      if (settings.route) elapsed += dt;
    }
    dusk = T.MathUtils.damp(dusk, settings.dusk ? 1 : 0, 5, dt);
    sun.color.copy(daySun).lerp(moon, dusk);
    sky.color.copy(daySky).lerp(evening, dusk);
    sky.intensity = 1.72 - 1.07 * dusk;
    sun.intensity = 2.07 - 1.53 * dusk;
    bridge.visible = !!settings.route;
    const rise = reduced.matches ? 1 : T.MathUtils.smoothstep(elapsed, 0, 0.72);
    bridge.position.y = -(1 - rise) * 1.22;
    const beat = crossingBeat(elapsed);
    walk(rabbit, beat.rabbit, (beat.turn - 0.5) * Math.PI, beat.dip);
    const arrived = walk(mouse, beat.mouse, Math.PI / 2, beat.dip);
    if (
      settings.close &&
      reduced.matches &&
      !manual &&
      arrived &&
      moment !== "delivered"
    ) {
      controls.target.set(3.7, 0.58, -1.4);
      camera.position.set(2.96, 1.9, camera.aspect < 0.9 ? 3.92 : 2.8);
    }
    if (follow) {
      const a = rabbit.root.position,
        b = mouse.root.position;
      const t = T.MathUtils.smoothstep(elapsed, 7.5, 9);
      aim.set(
        (a.x + b.x) * 0.5 * t,
        0.77 + t * ((a.y + b.y) * 0.5 - 0.46),
        road.z + t * ((a.z + b.z) * 0.5 - road.z)
      );
      end.set(
        aim.x - 0.74,
        aim.y + 0.8 + 0.52 * t,
        aim.z + (camera.aspect < 0.9 ? 5.32 : 4.2)
      );
    }
    if (framing || follow) {
      const ease = 1 - Math.exp(-dt * (framing ? 6.3 : 4.1));
      camera.position.lerp(end, ease);
      controls.target.lerp(aim, ease);
      if (camera.position.distanceTo(end) < 0.002) framing = false;
    }
    controls.update();
    gift.visible = arrived;
    if (mouse.parcel) mouse.parcel.visible = !arrived;
    hearth.intensity = T.MathUtils.damp(
      hearth.intensity,
      0.22 + dusk * 0.88 + (arrived ? 0.68 : 0),
      3,
      dt
    );
    const current: Moment = !settings.route
      ? "waiting"
      : arrived
      ? "delivered"
      : elapsed < 3.8
      ? "walking"
      : elapsed < 7.5
      ? "greeting"
      : "homeward";
    if (current !== moment) {
      moment = current;
      report(moment);
      if (arrived) villageAudio.playDeliveryChime();
    }
    const breezeTime = reduced.matches ? 0 : time;
    const wind = sampleVillageWind(breezeTime, 4.98, -2.15);
    crown.rotation.z = -0.018 * wind.dx;
    secondCrown.rotation.z =
      -0.022 * sampleVillageWind(breezeTime, -4.68, -2.84).dx;
    for (let i = 0; i < smoke.count; i++) {
      const t = (i / smoke.count + breezeTime * 0.17) % 1;
      puff.position.set(
        2.97 + wind.dx * t * t,
        2.5 + 1.32 * t,
        -3.08 + wind.dz * t
      );
      puff.scale.setScalar(0.065 + 0.14 * Math.sin(Math.PI * t));
      puff.updateMatrix();
      smoke.setMatrixAt(i, puff.matrix);
    }
    smoke.instanceMatrix.needsUpdate = true;
    const z = ((breezeTime * 0.39 + 2.2) % 9.8) - 4.9;
    leaf.position.set(
      riverCenter(z) + Math.sin(2 * z) * 0.26,
      riverY + 0.014,
      z
    );
    leaf.rotation.y = z * 1.86;
    rabbit.lantern?.getWorldPosition(lantern);
    water.material.uniforms.time!.value = breezeTime;
    water.material.uniforms.dusk!.value = dusk;
    water.material.uniforms.glow!.value.set(lantern.x, lantern.z);
    renderer.render(scene, camera);
    id = requestAnimationFrame(tick);
  }
  id = requestAnimationFrame(tick);
  return {
    set,
    dispose() {
      cancelAnimationFrame(id);
      observer.disconnect();
      controls.dispose();
      canvas.removeEventListener("pointerdown", down, true);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", cancel);
      canvas.removeEventListener("pointerleave", leave);
      scene.traverse((obj) => {
        if (obj instanceof T.Mesh) {
          obj.geometry.dispose();
          obj.material.dispose();
        }
      });
      smoke.dispose();
      for (const item of roads.values())
        if (item !== road) item.geometry.dispose();
      sun.shadow.dispose();
      renderer.dispose();
    },
  };
}
