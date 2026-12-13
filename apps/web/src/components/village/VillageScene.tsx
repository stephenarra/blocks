import { StoryIllustration } from "./StoryIllustration";
import {
  memo,Suspense,
  useCallback,
  useEffect,
  useMemo,
  type MouseEvent as ReactMouseEvent,
  type MutableRefObject,
} from "react";
import { Canvas } from "@react-three/fiber";
import {
  gridToWorldXZ,
  type DerivedVillageFeatures,
  type GridCoord,
  type VillageBuilding,
  type VillageBuildingKind,
  type VillageCard,
  type VillageColorId,
  type VillageCommand,
  type VillageSimState,
  type VillageThreatBuoy,
  type VillageWorld,
} from "@blocks/core";
import { VillageBuildings } from "@/components/village/VillageBuildings";
import { VillageCamera, type VillageCameraCommand } from "@/components/village/VillageCamera";
import { VillageCombatLayer } from "@/components/village/VillageCombatLayer";
import { VillageEnvironment } from "@/components/village/VillageEnvironment";
import { VillageInteraction } from "@/components/village/VillageInteraction";
import { VillageLife } from "@/components/village/VillageLife";
import { VillagePathsAndWalls } from "@/components/village/VillagePathsAndWalls";
import {PaintedVillage} from "./PaintedVillage";
import { VillageTerrain, TerrainGuides } from "@/components/village/VillageTerrain";
import { buildVillageField } from "@/components/village/villageField";
import { villageAudio } from "@/components/village/villageAudio";
import type {
  VillagePeerCursor,
  VillageTerraBrush,
  VillageTool,
} from "@/components/village/useVillageStore";

const CANVAS_CAMERA = {
  position: [9.6, 7.6, 11.4] as [number, number, number],
  fov: 35,
  near: 0.1,
  far: 180,
};

const CANVAS_GL = { antialias: true };
const CANVAS_DPR: [number, number] = [1, 2];

const blockOrbitMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
  event.preventDefault();
};

export interface VillageSceneProps {
  painted:boolean;
  storySubject?: VillageBuilding;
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
  onInspectCell?: (cell: GridCoord | null) => void;
  onClearCardSelection?: () => void;
  cameraCommand?: VillageCameraCommand | null;
  /** 0..1 through Day in Play mode. Omit in Sandbox. */
  dayProgress?: number;
  onSelectThreatBuoy?: (buoy: VillageThreatBuoy) => void;
}

export const VillageScene = memo(function VillageScene({
  painted,world,storySubject,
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
  onInspectCell,
  onClearCardSelection,
  cameraCommand = null,
  dayProgress,
  onSelectThreatBuoy,
}: VillageSceneProps) {
  const field = useMemo(
    () => buildVillageField(world, features),
    [features, world]
  );

  useEffect(() => () => field.dispose(), [field]);

  const handlePointerDown = useCallback(() => {
    villageAudio.unlock();
  }, []);

  const handleDispatch = useCallback(
    (command: VillageCommand) => {
      if (command.type === "place_building") {
        villageAudio.playPlaceBuilding();
      } else if (
        command.type === "draw_path" ||
        command.type === "draw_wall" ||
        command.type === "paint_foliage"
      ) {
        villageAudio.playPlacePath();
      }
      onDispatch(command);
    },
    [onDispatch]
  );

  const handlePlayCardAt = useCallback(
    (cell: GridCoord): boolean => {
      if (!onPlayCardAt) return false;
      const played = onPlayCardAt(cell);
      if (played) {
        if (
          selectedCard?.kind === "cottage" ||
          selectedCard?.kind === "market" ||
          selectedCard?.kind === "windmill" ||
          selectedCard?.kind === "watchtower"
        ) {
          villageAudio.playPlaceBuilding();
        } else {
          villageAudio.playPlacePath();
        }
      }
      return played;
    },
    [onPlayCardAt, selectedCard?.kind]
  );

  const lanternPositions = useMemo(() => {
    const out: [number, number, number][] = [];
    for (const lantern of features.lanterns) {
      if (out.length >= 16) break;
      const [wx, wz] = gridToWorldXZ(
        lantern.gx,
        lantern.gz,
        world.width,
        world.height
      );
      out.push([wx, lantern.y, wz]);
    }
    if (out.length < 16) {
      for (const building of Object.values(world.buildings)) {
        if (out.length >= 16) break;
        const [wx, wz] = gridToWorldXZ(
          building.gx,
          building.gz,
          world.width,
          world.height
        );
        // Prioritize cozy riverside/coastal buildings so warm windows reflect on water
        if (field.sampleWaterDistance(wx, wz) <= 3.5) {
          out.push([wx, field.sampleHeight(wx, wz) + 0.55, wz]);
        }
      }
    }
    return out;
  }, [features.lanterns, field, world.buildings, world.height, world.width]);

  return (
    <div
      className="h-dvh w-screen touch-none select-none overflow-hidden"
      onContextMenu={blockOrbitMenu}
      onPointerDown={handlePointerDown}
    >
      <Canvas
        shadows={!painted}
        dpr={CANVAS_DPR}
        camera={CANVAS_CAMERA}
        gl={CANVAS_GL}
        className="h-full w-full"
      >
        {painted?<><Suspense fallback={null}><PaintedVillage world={world} features={features} field={field} agents={simState.agents} simStateRef={simStateRef}/></Suspense>
        {!storySubject && <TerrainGuides world={world} field={field} hoveredCell={hoveredCell} validCardCells={validCardCells} selectedCard={selectedCard}/>}</>:<>
        <VillageEnvironment
          timeOfDay={world.timeOfDay}
          dayProgress={dayProgress}
          waterFieldTexture={field.waterTexture}
          lanternPositions={lanternPositions}
        />
        <VillageTerrain
          world={world}
          features={features}
          hoveredCell={hoveredCell}
          validCardCells={validCardCells}
          selectedCard={selectedCard}
          field={field}
        />
        </>}
        {!painted && (
          <VillagePathsAndWalls
            painted={painted}
            world={world}
            features={features}
            timeOfDay={world.timeOfDay}
            field={field}
          />
        )}
        {!painted && (
          <VillageBuildings
            painted={painted}
            world={world}
            timeOfDay={world.timeOfDay}
            field={field}
          />
        )}
        <VillageLife painted={painted}
          world={world}
          simState={simState}
          timeOfDay={world.timeOfDay}
          simStateRef={simStateRef}
          field={field}
        />
        {world.mode === "flow" ? (
          <VillageCombatLayer
            world={world}
            simState={simState}
            simStateRef={simStateRef}
            onSelectThreatBuoy={onSelectThreatBuoy}
          />
        ) : null}
        {storySubject && <StoryIllustration dusk={world.timeOfDay === "dusk"} />}
        <VillageCamera
          storySubject={storySubject}
          field={field}
          isDrawingRef={isDrawingRef}
          cameraCommand={cameraCommand}
          worldWidth={world.width}
          worldHeight={world.height}
        />
        {!storySubject && <VillageInteraction painted={painted}
          world={world}
          tool={tool}
          buildKind={buildKind}
          buildColor={buildColor}
          terraBrush={terraBrush}
          hoveredCell={hoveredCell}
          peerCursors={peerCursors}
          isDrawingRef={isDrawingRef}
          onHoverCell={onHoverCell}
          onDispatch={handleDispatch}
          selectedCard={selectedCard}
          validCardCells={validCardCells}
          onPlayCardAt={onPlayCardAt ? handlePlayCardAt : undefined}
          onInspectCell={onInspectCell}
          onClearCardSelection={onClearCardSelection}
        />}
      </Canvas>
    </div>
  );
});
