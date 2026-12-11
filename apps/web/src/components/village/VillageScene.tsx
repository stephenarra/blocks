import { memo, type MouseEvent as ReactMouseEvent, type MutableRefObject } from "react";
import { Canvas } from "@react-three/fiber";
import type {
  DerivedVillageFeatures,
  GridCoord,
  VillageBuildingKind,
  VillageCard,
  VillageColorId,
  VillageCommand,
  VillageSimState,
  VillageWorld,
} from "@blocks/core";
import { VillageBuildings } from "@/components/village/VillageBuildings";
import { VillageCamera } from "@/components/village/VillageCamera";
import { VillageEnvironment } from "@/components/village/VillageEnvironment";
import { VillageInteraction } from "@/components/village/VillageInteraction";
import { VillageLife } from "@/components/village/VillageLife";
import { VillagePathsAndWalls } from "@/components/village/VillagePathsAndWalls";
import { VillageTerrain } from "@/components/village/VillageTerrain";
import type {
  VillagePeerCursor,
  VillageTerraBrush,
  VillageTool,
} from "@/components/village/useVillageStore";

const CANVAS_CAMERA = {
  position: [11, 12.5, 13] as [number, number, number],
  fov: 38,
  near: 0.1,
  far: 160,
};

const CANVAS_GL = { antialias: true };
const CANVAS_DPR: [number, number] = [1, 2];

const blockOrbitMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
  event.preventDefault();
};

export interface VillageSceneProps {
  world: VillageWorld;
  features: DerivedVillageFeatures;
  simState: VillageSimState;
  simStateRef: MutableRefObject<VillageSimState>;
  tool: VillageTool;
  buildKind: VillageBuildingKind;
  buildColor: VillageColorId;
  terraBrush: VillageTerraBrush;
  hoveredCell: GridCoord | null;
  peerCursors: VillagePeerCursor[];
  isDrawingRef: MutableRefObject<boolean>;
  onHoverCell: (cell: GridCoord | null) => void;
  onDispatch: (command: VillageCommand) => void;
  selectedCard?: VillageCard | null;
  validCardCells?: Set<string>;
  onPlayCardAt?: (cell: GridCoord) => boolean;
}

export const VillageScene = memo(function VillageScene({
  world,
  features,
  simState,
  simStateRef,
  tool,
  buildKind,
  buildColor,
  terraBrush,
  hoveredCell,
  peerCursors,
  isDrawingRef,
  onHoverCell,
  onDispatch,
  selectedCard = null,
  validCardCells,
  onPlayCardAt,
}: VillageSceneProps) {
  return (
    <div
      className="h-dvh w-screen touch-none select-none overflow-hidden"
      onContextMenu={blockOrbitMenu}
    >
      <Canvas
        shadows
        dpr={CANVAS_DPR}
        camera={CANVAS_CAMERA}
        gl={CANVAS_GL}
        className="h-full w-full"
      >
        <VillageEnvironment timeOfDay={world.timeOfDay} />
        <VillageTerrain
          world={world}
          features={features}
          hoveredCell={hoveredCell}
          validCardCells={validCardCells}
          selectedCard={selectedCard}
        />
        <VillagePathsAndWalls
          world={world}
          features={features}
          timeOfDay={world.timeOfDay}
        />
        <VillageBuildings world={world} timeOfDay={world.timeOfDay} />
        <VillageLife
          world={world}
          simState={simState}
          timeOfDay={world.timeOfDay}
          simStateRef={simStateRef}
        />
        <VillageCamera isDrawingRef={isDrawingRef} />
        <VillageInteraction
          world={world}
          tool={tool}
          buildKind={buildKind}
          buildColor={buildColor}
          terraBrush={terraBrush}
          hoveredCell={hoveredCell}
          peerCursors={peerCursors}
          isDrawingRef={isDrawingRef}
          onHoverCell={onHoverCell}
          onDispatch={onDispatch}
          selectedCard={selectedCard}
          validCardCells={validCardCells}
          onPlayCardAt={onPlayCardAt}
        />
      </Canvas>
    </div>
  );
});
