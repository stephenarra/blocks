import {
  expandSymmetryPositions,
  getStampDefinition,
  rotateStampParts,
} from "@blocks/core";
import {
  type AwarenessProps,
  COLOR_MODE,
  DRAW_MODE,
  STAMP_MODE,
} from "@/stores/editor/store";
import {
  useLocalState,
  useSharedState,
  useStore,
  useUsers,
} from "@/stores/editor/useStore";
import { getPartGeometry, quarterTurnToRadians } from "./parts/geometries";

const arr = [DRAW_MODE, COLOR_MODE] as string[];
const getColor = (data: AwarenessProps) => {
  if (arr.includes(data.mode)) return data.color;
  return "white";
};

export default function UserIndication() {
  const { clientId } = useStore();
  const { symmetry, detailScale, autoOrient, hoverRotation } = useLocalState();
  const { bounds } = useSharedState();
  const users = useUsers();

  return (
    <>
      {Array.from(users.entries())
        .filter(([, data]) => data.position)
        .map(([id, data]) => {
          const isSelf = id === clientId;
          const opacity = isSelf ? 0.5 : 0.3;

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
          const activeRot =
            isSelf && isDraw && autoOrient && hoverRotation
              ? hoverRotation
              : data.partRotation;
          const rotation = isDraw
            ? quarterTurnToRadians(activeRot)
            : ([0, 0, 0] as [number, number, number]);
          const ghostScale = isDraw
            ? (isSelf ? detailScale : data.detailScale ?? 1)
            : 1;

          const positions =
            isSelf &&
            isDraw &&
            (symmetry.x || symmetry.y || symmetry.z || symmetry.radial4)
              ? expandSymmetryPositions(
                  [data.position],
                  symmetry,
                  bounds as never,
                  detailScale
                )
              : [data.position];

          return (
            <group key={id}>
              {positions.map((pos, idx) => (
                <mesh
                  key={idx}
                  position={pos}
                  rotation={rotation}
                  scale={[ghostScale, ghostScale, ghostScale]}
                  geometry={geometry}
                >
                  <meshBasicMaterial
                    color={getColor(data)}
                    opacity={idx === 0 ? opacity : opacity * 0.65}
                    transparent={true}
                  />
                </mesh>
              ))}
            </group>
          );
        })}
    </>
  );
}
