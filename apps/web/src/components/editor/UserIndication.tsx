import { getStampDefinition, rotateStampParts } from "@blocks/core";
import {
  type AwarenessProps,
  COLOR_MODE,
  DRAW_MODE,
  STAMP_MODE,
} from "@/stores/editor/store";
import { useStore, useUsers } from "@/stores/editor/useStore";
import { getPartGeometry, quarterTurnToRadians } from "./parts/geometries";

const arr = [DRAW_MODE, COLOR_MODE] as string[];
const getColor = (data: AwarenessProps) => {
  if (arr.includes(data.mode)) return data.color;
  return "white";
};

export default function UserIndication() {
  const { clientId } = useStore();
  const users = useUsers();

  return (
    <>
      {Array.from(users.entries())
        .filter(([, data]) => data.position)
        .map(([id, data]) => {
          const opacity = id === clientId ? 0.5 : 0.3;

          if (data.mode === STAMP_MODE) {
            const stamp = getStampDefinition(data.activeStampId);
            const rotatedParts = rotateStampParts(
              stamp.parts,
              data.partRotation?.[1] ?? 0
            );
            return (
              <group key={id} position={data.position}>
                {rotatedParts.map((part, idx) => (
                  <mesh
                    key={idx}
                    position={part.offset}
                    rotation={quarterTurnToRadians(part.rotation)}
                    geometry={getPartGeometry(part.kind)}
                  >
                    <meshBasicMaterial
                      color={
                        part.useActiveColor
                          ? data.color
                          : part.color ?? data.color
                      }
                      opacity={opacity}
                      transparent={true}
                    />
                  </mesh>
                ))}
              </group>
            );
          }

          const isDraw = data.mode === DRAW_MODE;
          const geometry = getPartGeometry(isDraw ? data.partKind : "cube");
          const rotation = isDraw
            ? quarterTurnToRadians(data.partRotation)
            : ([0, 0, 0] as [number, number, number]);

          return (
            <mesh
              key={id}
              position={data.position}
              rotation={rotation}
              geometry={geometry}
            >
              <meshBasicMaterial
                color={getColor(data)}
                opacity={opacity}
                transparent={true}
              />
            </mesh>
          );
        })}
    </>
  );
}
