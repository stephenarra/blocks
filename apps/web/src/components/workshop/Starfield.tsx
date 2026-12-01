import { useMemo } from "react";

export const Starfield: React.FC<{ anchorZ?: number }> = ({ anchorZ = 0 }) => {
  const positions = useMemo(() => {
    const count = 420;
    const arr = new Float32Array(count * 3);
    let seed = 42;
    const next = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      arr[i * 3] = (next() - 0.5) * 140;
      arr[i * 3 + 1] = -18 + (next() - 0.5) * 32;
      arr[i * 3 + 2] = (next() - 0.5) * 180;
    }
    return arr;
  }, []);

  return (
    <points position={[0, 0, Math.round(anchorZ / 60) * 60]}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          args={[positions, 3]}
        />
      </bufferGeometry>
      <pointsMaterial
        color="#93C5FD"
        size={0.28}
        sizeAttenuation
        transparent
        opacity={0.75}
      />
    </points>
  );
};
