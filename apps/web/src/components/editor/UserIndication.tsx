import {
  type AwarenessProps,
  COLOR_MODE,
  DRAW_MODE,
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
                opacity={id === clientId ? 0.5 : 0.3}
                transparent={true}
              />
            </mesh>
          );
        })}
    </>
  );
}
