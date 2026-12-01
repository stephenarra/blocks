import { useMemo, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { getThrusterForceDirection, type Part, type TrialEnvironment } from "@blocks/core";
import type { ProvingSimSnapshot } from "@/simulation/provingGroundSim";
import { playBreakSound, playWarningSound } from "@/lib/sound";

const CAPACITY = 96;
const EXHAUST = new THREE.Color("#fb923c");
const DUST = new THREE.Color("#cbd5e1");
const IMPACT = new THREE.Color("#fde68a");
const NO_RAYCAST = () => null;

export function TrialParticles({
  snapshot,
  parts,
  minY,
  environment,
}: {
  snapshot: RefObject<ProvingSimSnapshot | null>;
  parts: Record<string, Part>;
  minY: number;
  environment: TrialEnvironment;
}) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const nextParticle = useRef(0);
  const lastEmission = useRef(-Infinity);
  const lastLanding = useRef(-Infinity);
  const seenDetachments = useRef(new Set<string>());
  const particles = useMemo(
    () => Array.from({ length: CAPACITY }, () => ({
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      life: 0,
      color: EXHAUST,
    })),
    []
  );
  const scratch = useMemo(() => ({
    matrix: new THREE.Matrix4(),
    rotation: new THREE.Quaternion(),
    identity: new THREE.Quaternion(),
    scale: new THREE.Vector3(),
  }), []);

  useFrame((_, delta) => {
    const snap = snapshot.current;
    const instances = mesh.current;
    if (!snap || !instances) return;

    const emit = (life: number, color: THREE.Color) => {
      const particle = particles[nextParticle.current];
      if (!particle) return;
      nextParticle.current = (nextParticle.current + 1) % CAPACITY;
      particle.life = life;
      particle.color = color;
      return particle;
    };

    if (snap.status === "running" && snap.elapsed - lastEmission.current >= 0.06) {
      lastEmission.current = snap.elapsed;
      scratch.rotation.set(...snap.contraption.quaternion);
      for (const id of snap.firingThrusterIds) {
        const part = parts[id];
        if (!part) continue;
        const particle = emit(0.55, EXHAUST);
        if (!particle) continue;
        particle.velocity.set(...getThrusterForceDirection(part.rotation)).negate();
        particle.position.set(part.position[0], part.position[1] - minY + 0.5, part.position[2])
          .addScaledVector(particle.velocity, 0.78)
          .applyQuaternion(scratch.rotation);
        particle.position.x += snap.contraption.position[0];
        particle.position.y += snap.contraption.position[1];
        particle.position.z += snap.contraption.position[2];
        particle.velocity.applyQuaternion(scratch.rotation).multiplyScalar(5);
      }
    }

    let brokePart = false;
    for (const { partId, position } of snap.detachments) {
      if (seenDetachments.current.has(partId)) continue;
      seenDetachments.current.add(partId);
      brokePart = true;
      for (let i = 0; i < 6; i++) {
        const spark = emit(0.32, IMPACT);
        if (!spark) continue;
        const angle = i * Math.PI / 3;
        spark.position.set(...position);
        spark.velocity.set(Math.cos(angle) * 4, 1.5 + i * 0.3, Math.sin(angle) * 4);
      }
    }
    if (brokePart) playBreakSound();

    if (snap.landing && snap.landing.elapsed > lastLanding.current) {
      lastLanding.current = snap.landing.elapsed;
      const hard = snap.landing.impactG >= 18;
      if (hard && !brokePart) playWarningSound();
      const count = hard ? 16 : 8;
      for (let i = 0; i < count; i++) {
        const particle = emit(0.48, hard ? IMPACT : DUST);
        if (!particle) continue;
        const angle = i * Math.PI * 2 / count;
        particle.position.set(...snap.landing.position);
        particle.velocity.set(Math.cos(angle) * 3, 0.9 + (i % 3) * 0.45, Math.sin(angle) * 3);
      }
    }

    const dt = Math.min(delta, 0.05);
    const windStrength = Math.min(environment.airDensity, 2) * 2;
    let visible = 0;
    for (const particle of particles) {
      particle.life -= dt;
      if (particle.life <= 0) continue;
      particle.velocity.x += environment.wind[0] * windStrength * dt;
      particle.velocity.y += (environment.wind[1] * windStrength - 1.5) * dt;
      particle.velocity.z += environment.wind[2] * windStrength * dt;
      particle.position.addScaledVector(particle.velocity, dt);
      scratch.scale.setScalar(particle.life * 0.52);
      scratch.matrix.compose(particle.position, scratch.identity, scratch.scale);
      instances.setMatrixAt(visible, scratch.matrix);
      instances.setColorAt(visible, particle.color);
      visible++;
    }
    instances.count = visible;
    instances.instanceMatrix.needsUpdate = true;
    if (instances.instanceColor) instances.instanceColor.needsUpdate = true;
  });

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, CAPACITY]} count={0}
      frustumCulled={false} raycast={NO_RAYCAST}>
      <sphereGeometry args={[1, 6, 4]} />
      <meshBasicMaterial />
    </instancedMesh>
  );
}
