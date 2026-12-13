import { useCallback, useEffect, useRef, type MutableRefObject } from "react";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import {
  elevationToWorldY,
  getBuildingAt,
  getTileAt,
  gridToWorldXZ,
  tileKey,
  VILLAGE_COLORS,
  worldXZToGrid,
  type GridCoord,
  type VillageBuildingKind,
  type VillageCard,
  type VillageColorId,
  type VillageCommand,
  type VillageWorld,
} from "@blocks/core";
import type { VillagePeerCursor, VillageTerraBrush, VillageTool } from "./useVillageStore";

export interface VillageInteractionProps {
  painted?: boolean;
  world: VillageWorld;
  tool: VillageTool;
  buildKind: VillageBuildingKind;
  buildColor: VillageColorId;
  terraBrush: VillageTerraBrush;
  hoveredCell: GridCoord | null;
  peerCursors: VillagePeerCursor[];
  isDrawingRef: MutableRefObject<boolean>;
  onHoverCell: (cell: GridCoord | null) => void;
  onDispatch: (cmd: VillageCommand) => void;
  selectedCard?: VillageCard | null;
  validCardCells?: Set<string>;
  onPlayCardAt?: (cell: GridCoord) => boolean;
  onInspectCell?: (cell: GridCoord | null) => void;
  onClearCardSelection?: () => void;
}

const ISLAND_PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.28);
const HIT_POINT = new THREE.Vector3();
const FLAT_ROTATION: [number, number, number] = [-Math.PI / 2, 0, 0];
const RAYCASTER = new THREE.Raycaster();
const POINTER_NDC = new THREE.Vector2();

type CellStroke = {
  kind: "path";
  pointerId: number;
  cells: GridCoord[];
};

type PaintStroke = {
  kind: "paint";
  pointerId: number;
  tool: "wall" | "terra" | "erase";
  last: GridCoord;
  painted: Set<string>;
};

type BuildStroke = {
  kind: "build";
  pointerId: number;
  id: string;
  startClientY: number;
  lastClientY: number;
  startFloors: 1 | 2 | 3;
  lastFloors: 1 | 2 | 3;
  existed: boolean;
  color: VillageColorId;
};

type CardStroke = {
  kind: "card";
  pointerId: number;
  cardId: string;
  brush: boolean;
  visited: Set<string>;
  last: GridCoord;
  remaining: number;
};

type Stroke = CellStroke | PaintStroke | BuildStroke | CardStroke;

const BRUSH_CARD_KINDS: ReadonlySet<VillageCard["kind"]> = new Set([
  "cobble_road",
  "stone_wall",
  "pine_grove",
  "terrace_hill",
]);

const INSPECT_TAP_PX = 7;
const PLAY_TAP_PX = 8;
const DESELECT_TAP_PX = 6;

type TapKind = "inspect" | "play" | "deselect";

type TapCandidate = {
  pointerId: number;
  clientX: number;
  clientY: number;
  cell: GridCoord | null;
  kind: TapKind;
  moved: number;
};

const ignoreRaycast = () => undefined;

let buildingSeq = 0;

const nextBuildingId = (gx: number, gz: number): string => {
  buildingSeq += 1;
  const salt = Math.random().toString(36).slice(2, 7);
  return `b_${gx}_${gz}_${buildingSeq.toString(36)}_${salt}`;
};

const sameCell = (a: GridCoord, b: GridCoord): boolean => a.gx === b.gx && a.gz === b.gz;

const asFloors = (value: number): 1 | 2 | 3 => {
  if (value >= 3) return 3;
  if (value <= 1) return 1;
  return 2;
};

const nextVillageColor = (color: VillageColorId): VillageColorId => {
  const index = VILLAGE_COLORS.indexOf(color);
  return VILLAGE_COLORS[(index + 1) % VILLAGE_COLORS.length] ?? "terracotta";
};

/** Upward drag on a freshly placed cottage: 1, then 2, then 3. */
const stretchFloors = (deltaUp: number): 1 | 2 | 3 => {
  if (deltaUp >= 56) return 3;
  if (deltaUp >= 20) return 2;
  return 1;
};

/** Existing buildings start changing height once the finger has moved 24px. */
const draggedFloors = (start: 1 | 2 | 3, deltaUp: number): 1 | 2 | 3 | null => {
  if (Math.abs(deltaUp) <= 24) return null;
  const steps = Math.floor((Math.abs(deltaUp) - 24) / 34) + 1;
  const signed = deltaUp > 0 ? steps : -steps;
  return asFloors(start + signed);
};

const bresenham = (from: GridCoord, to: GridCoord): GridCoord[] => {
  const cells: GridCoord[] = [];
  let x = from.gx;
  let z = from.gz;
  const dx = Math.abs(to.gx - from.gx);
  const dz = Math.abs(to.gz - from.gz);
  const sx = from.gx < to.gx ? 1 : -1;
  const sz = from.gz < to.gz ? 1 : -1;
  let err = dx - dz;
  for (let guard = 0; guard < 48; guard += 1) {
    cells.push({ gx: x, gz: z });
    if (x === to.gx && z === to.gz) break;
    const doubled = 2 * err;
    if (doubled > -dz) {
      err -= dz;
      x += sx;
    }
    if (doubled < dx) {
      err += dx;
      z += sz;
    }
  }
  return cells;
};

/**
 * Walk from the stroke tip to `target`. Landing on the previous cell pops
 * the tip (Mini Motorways retract). Anything else extends the stroke.
 */
const extendPath = (
  stroke: GridCoord[],
  target: GridCoord
): { added: GridCoord[]; erased: GridCoord[] } => {
  const added: GridCoord[] = [];
  const erased: GridCoord[] = [];
  const tip = stroke[stroke.length - 1];
  if (!tip || sameCell(tip, target)) return { added, erased };
  const line = bresenham(tip, target).slice(1);
  for (const cell of line) {
    const previous = stroke.length >= 2 ? stroke[stroke.length - 2] : undefined;
    if (previous && sameCell(cell, previous)) {
      const removed = stroke.pop();
      if (removed) erased.push(removed);
      continue;
    }
    const currentTip = stroke[stroke.length - 1];
    if (currentTip && sameCell(currentTip, cell)) continue;
    stroke.push(cell);
    added.push(cell);
  }
  return { added, erased };
};

const freshCells = (from: GridCoord, to: GridCoord, painted: Set<string>): GridCoord[] => {
  const line = sameCell(from, to) ? [to] : bresenham(from, to);
  const fresh: GridCoord[] = [];
  for (const cell of line) {
    const key = tileKey(cell.gx, cell.gz);
    if (painted.has(key)) continue;
    painted.add(key);
    fresh.push(cell);
  }
  return fresh;
};

function raycastVillagePlane(
  this: THREE.Mesh,
  raycaster: THREE.Raycaster,
  intersects: THREE.Intersection[]
) {
  if (!raycaster.ray.intersectPlane(ISLAND_PLANE, HIT_POINT)) return;
  if (Math.abs(HIT_POINT.x) > 10 || Math.abs(HIT_POINT.z) > 10) return;
  intersects.push({
    distance: 0.001,
    point: HIT_POINT.clone(),
    object: this,
  });
}

// The illustrated facades face the camera. Use the projected facade on
// taps so the door and windows select the same cell as the foundation.
// Drawing strokes continue to target the ground behind the illustration.
function facadeCell(world:VillageWorld,camera:THREE.Camera,hit:THREE.Vector3):GridCoord|null{
 const projection=hit.clone().project(camera);
 const base=new THREE.Vector3();
 const right=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,0);
 let closest=Infinity;
 let cell:GridCoord|null=null;
 for(const b of Object.values(world.buildings)){
 const [x,z]=gridToWorldXZ(b.gx,b.gz,world.width,world.height);
 base.set(x,elevationToWorldY(getTileAt(world,b.gx,b.gz).elevation),z);
 const distance=base.distanceTo(camera.position);
 if(distance>=closest)continue;
 const screen=base.clone().project(camera);
 const unit=base.add(right).project(camera).x-screen.x;
 const dx=(projection.x-screen.x)/unit;
 const dy=(projection.y-screen.y)/unit*camera.projectionMatrix.elements[0]!/camera.projectionMatrix.elements[5]!;
 const halfWidth=b.kind==="mill"||b.kind==="tower"?.52:.83;
 if(Math.abs(dx)>halfWidth||dy<-.12||dy>1.37+.1*(b.floors-1))continue;
 closest=distance;
 cell={gx:b.gx,gz:b.gz};
 }
 return cell;
}

const projectCell = (
  event: { clientX: number; clientY: number },
  camera: THREE.Camera,
  element: HTMLCanvasElement
): GridCoord | null => {
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  POINTER_NDC.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  POINTER_NDC.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  RAYCASTER.setFromCamera(POINTER_NDC, camera);
  if (!RAYCASTER.ray.intersectPlane(ISLAND_PLANE, HIT_POINT)) return null;
  if (Math.abs(HIT_POINT.x) > 10 || Math.abs(HIT_POINT.z) > 10) return null;
  return worldXZToGrid(HIT_POINT.x, HIT_POINT.z);
};

const paintTerra = (
  cells: GridCoord[],
  brush: VillageTerraBrush,
  dispatch: (command: VillageCommand) => void
) => {
  if (cells.length === 0) return;
  if (brush === "trees" || brush === "flowers") {
    const command: VillageCommand = { type: "paint_foliage", cells, foliage: brush };
    dispatch(command);
    return;
  }
  const command: VillageCommand = { type: "paint_terrain", cells, terrain: brush };
  dispatch(command);
};

function PeerCursorMark({
  peer,
  world,
}: {
  peer: VillagePeerCursor;
  world: VillageWorld;
}) {
  const dotRef = useRef<THREE.Mesh>(null);
  const [x, z] = gridToWorldXZ(peer.gx, peer.gz, world.width, world.height);
  const y = elevationToWorldY(getTileAt(world, peer.gx, peer.gz).elevation) + 0.05;

  useFrame(({ clock }) => {
    const dot = dotRef.current;
    if (!dot) return;
    dot.position.y = 0.58 + Math.sin(clock.elapsedTime * 2.4 + peer.clientId) * 0.07;
  });

  return (
    <group position={[x, y, z]}>
      <mesh rotation={FLAT_ROTATION} raycast={ignoreRaycast}>
        <ringGeometry args={[0.32, 0.46, 40]} />
        <meshBasicMaterial
          color={peer.color}
          transparent
          opacity={0.95}
          depthWrite={false}
          toneMapped={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh rotation={FLAT_ROTATION} position={[0, -0.01, 0]} raycast={ignoreRaycast}>
        <ringGeometry args={[0.46, 0.7, 40]} />
        <meshBasicMaterial
          color={peer.color}
          transparent
          opacity={0.28}
          depthWrite={false}
          toneMapped={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh ref={dotRef} position={[0, 0.58, 0]} raycast={ignoreRaycast}>
        <sphereGeometry args={[0.075, 18, 14]} />
        <meshBasicMaterial color={peer.color} toneMapped={false} />
      </mesh>
    </group>
  );
}

export function VillageInteraction({
  painted=false,
  world,
  tool,
  buildKind,
  buildColor,
  terraBrush,
  peerCursors,
  isDrawingRef,
  onHoverCell,
  onDispatch,
  selectedCard = null,
  validCardCells,
  onPlayCardAt,
  onInspectCell,
  onClearCardSelection,
}: VillageInteractionProps) {
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  const propsRef = useRef({
    world,
    tool,
    buildKind,
    buildColor,
    terraBrush,
    onHoverCell,
    onDispatch,
    isDrawingRef,
    selectedCard,
    validCardCells,
    onPlayCardAt,
    onInspectCell,
    onClearCardSelection,
  });
  propsRef.current = {
    world,
    tool,
    buildKind,
    buildColor,
    terraBrush,
    onHoverCell,
    onDispatch,
    isDrawingRef,
    selectedCard,
    validCardCells,
    onPlayCardAt,
    onInspectCell,
    onClearCardSelection,
  };
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const glRef = useRef(gl);
  glRef.current = gl;
  const strokeRef = useRef<Stroke | null>(null);
  const tapCandidateRef = useRef<TapCandidate | null>(null);
  const pointersRef = useRef(new Set<number>());

  const hover = useCallback((cell: GridCoord | null) => {
    propsRef.current.onHoverCell(cell);
  }, []);

  const eraseCell = useCallback((cell: GridCoord) => {
    const current = propsRef.current.world;
    const tile = getTileAt(current, cell.gx, cell.gz);
    const building = getBuildingAt(current, cell.gx, cell.gz);
    const dispatch = propsRef.current.onDispatch;
    if (building) {
      const command: VillageCommand = { type: "remove_building", id: building.id };
      dispatch(command);
    }
    if (tile.hasPath) {
      const command: VillageCommand = { type: "draw_path", cells: [cell], erase: true };
      dispatch(command);
    }
    if (tile.hasWall) {
      const command: VillageCommand = { type: "draw_wall", cells: [cell], erase: true };
      dispatch(command);
    }
    if (tile.foliage !== "none") {
      const command: VillageCommand = {
        type: "paint_foliage",
        cells: [cell],
        foliage: "none",
      };
      dispatch(command);
    }
  }, []);

  const releasePointer = useCallback((pointerId: number) => {
    const element = glRef.current.domElement;
    if (!element.hasPointerCapture(pointerId)) return;
    try {
      element.releasePointerCapture(pointerId);
    } catch {
      // The pointer can already be gone when a second finger cancels the stroke.
    }
  }, []);

  const endStroke = useCallback(
    (pointerId: number, clientY: number, allowTap: boolean) => {
      const stroke = strokeRef.current;
      if (!stroke || stroke.pointerId !== pointerId) return;
      strokeRef.current = null;
      propsRef.current.isDrawingRef.current = false;
      releasePointer(pointerId);
      if (!allowTap || stroke.kind !== "build" || !stroke.existed) return;
      const delta = Math.abs(clientY - stroke.startClientY);
      if (delta > 12 || stroke.lastFloors !== stroke.startFloors) return;
      const command: VillageCommand = {
        type: "update_building",
        id: stroke.id,
        color: nextVillageColor(stroke.color),
      };
      propsRef.current.onDispatch(command);
    },
    [releasePointer]
  );

  const cancelStroke = useCallback(
    (pointerId: number | null) => {
      const stroke = strokeRef.current;
      if (!stroke) return;
      if (pointerId !== null && stroke.pointerId !== pointerId) return;
      strokeRef.current = null;
      propsRef.current.isDrawingRef.current = false;
      releasePointer(stroke.pointerId);
    },
    [releasePointer]
  );

  const discardTap = useCallback((pointerId: number | null) => {
    const tap = tapCandidateRef.current;
    if (!tap) return;
    if (pointerId !== null && tap.pointerId !== pointerId) return;
    tapCandidateRef.current = null;
  }, []);

  const finishTap = useCallback((event: { pointerId: number; clientX: number; clientY: number }) => {
    const tap = tapCandidateRef.current;
    if (!tap || tap.pointerId !== event.pointerId) return;
    tapCandidateRef.current = null;
    const dist = Math.max(
      tap.moved,
      Math.hypot(event.clientX - tap.clientX, event.clientY - tap.clientY)
    );
    const props = propsRef.current;
    if (tap.kind === "deselect") {
      if (dist >= DESELECT_TAP_PX) return;
      if (props.world.mode !== "flow" || !props.selectedCard) return;
      props.onClearCardSelection?.();
      return;
    }
    if (tap.kind === "inspect") {
      if (dist >= INSPECT_TAP_PX || !tap.cell) return;
      const cell = tap.cell;
      const building = getBuildingAt(props.world, cell.gx, cell.gz);
      const tile = getTileAt(props.world, cell.gx, cell.gz);
      const bridge = tile.terrain === "water" && tile.hasPath;
      props.onInspectCell?.(building || bridge || tile.hasPath ? cell : null);
      return;
    }
    if (dist >= PLAY_TAP_PX || !tap.cell) return;
    if (props.world.mode !== "flow" || !props.selectedCard) return;
    if (BRUSH_CARD_KINDS.has(props.selectedCard.kind)) return;
    const key = tileKey(tap.cell.gx, tap.cell.gz);
    if (!props.validCardCells?.has(key)) return;
    props.onPlayCardAt?.(tap.cell);
  }, []);

  const moveStroke = useCallback(
    (cell: GridCoord, clientY: number) => {
      const stroke = strokeRef.current;
      if (!stroke) return;
      hover(cell);
      if (stroke.kind === "card") {
        if (!stroke.brush || stroke.remaining <= 0) return;
        const play = propsRef.current.onPlayCardAt;
        if (!play) {
          stroke.remaining = 0;
          return;
        }
        const steps = bresenham(stroke.last, cell);
        stroke.last = cell;
        for (const step of steps) {
          if (stroke.remaining <= 0) break;
          const stepKey = tileKey(step.gx, step.gz);
          if (stroke.visited.has(stepKey)) continue;
          if (propsRef.current.selectedCard?.id !== stroke.cardId) {
            stroke.remaining = 0;
            break;
          }
          stroke.visited.add(stepKey);
          if (!play(step)) {
            stroke.remaining = 0;
            break;
          }
          stroke.remaining -= 1;
        }
        return;
      }
      if (stroke.kind === "build") {
        stroke.lastClientY = clientY;
        const deltaUp = stroke.startClientY - clientY;
        const nextFloors = stroke.existed
          ? draggedFloors(stroke.startFloors, deltaUp)
          : stretchFloors(deltaUp);
        if (!nextFloors || nextFloors === stroke.lastFloors) return;
        stroke.lastFloors = nextFloors;
        const command: VillageCommand = {
          type: "update_building",
          id: stroke.id,
          floors: nextFloors,
        };
        propsRef.current.onDispatch(command);
        return;
      }
      if (stroke.kind === "path") {
        const { added, erased } = extendPath(stroke.cells, cell);
        if (erased.length > 0) {
          const command: VillageCommand = { type: "draw_path", cells: erased, erase: true };
          propsRef.current.onDispatch(command);
        }
        if (added.length > 0) {
          const command: VillageCommand = { type: "draw_path", cells: added };
          propsRef.current.onDispatch(command);
        }
        return;
      }
      const fresh = freshCells(stroke.last, cell, stroke.painted);
      stroke.last = cell;
      if (fresh.length === 0) return;
      if (stroke.tool === "wall") {
        const command: VillageCommand = { type: "draw_wall", cells: fresh };
        propsRef.current.onDispatch(command);
        return;
      }
      if (stroke.tool === "terra") {
        paintTerra(fresh, propsRef.current.terraBrush, propsRef.current.onDispatch);
        return;
      }
      for (const item of fresh) eraseCell(item);
    },
    [eraseCell, hover]
  );

  const startStroke = useCallback(
    (cell: GridCoord, event: ThreeEvent<PointerEvent>) => {
      const props = propsRef.current;
      if (props.world.mode === "flow") {
        const card = props.selectedCard ?? null;
        const brush = card !== null && BRUSH_CARD_KINDS.has(card.kind);
        if (!card || !brush) return;
        props.isDrawingRef.current = true;
        hover(cell);
        try {
          glRef.current.domElement.setPointerCapture(event.pointerId);
        } catch {
          // Capture can fail if the pointer was already released.
        }
        const play = props.onPlayCardAt;
        const key = tileKey(cell.gx, cell.gz);
        const visited = new Set<string>([key]);
        let remaining = brush && card ? card.charges : 0;
        if (card && play && props.validCardCells?.has(key)) {
          const placed = play(cell);
          if (!placed || !brush) remaining = 0;
          else remaining = Math.max(0, card.charges - 1);
        }
        strokeRef.current = {
          kind: "card",
          pointerId: event.pointerId,
          cardId: card?.id ?? "",
          brush,
          visited,
          last: cell,
          remaining,
        };
        return;
      }
      if (props.tool === "build") {
        const building = getBuildingAt(props.world, cell.gx, cell.gz);
        const tile = getTileAt(props.world, cell.gx, cell.gz);
        if (!building && tile.terrain === "water") return;
      }
      props.isDrawingRef.current = true;
      hover(cell);
      try {
        glRef.current.domElement.setPointerCapture(event.pointerId);
      } catch {
        // Capture can fail if the pointer was already released.
      }

      if (props.tool === "build") {
        const building = getBuildingAt(props.world, cell.gx, cell.gz);
        if (building) {
          strokeRef.current = {
            kind: "build",
            pointerId: event.pointerId,
            id: building.id,
            startClientY: event.clientY,
            lastClientY: event.clientY,
            startFloors: building.floors,
            lastFloors: building.floors,
            existed: true,
            color: building.color,
          };
          return;
        }
        const id = nextBuildingId(cell.gx, cell.gz);
        const command: VillageCommand = {
          type: "place_building",
          id,
          gx: cell.gx,
          gz: cell.gz,
          kind: props.buildKind,
          color: props.buildColor,
          floors: 1,
        };
        props.onDispatch(command);
        strokeRef.current = {
          kind: "build",
          pointerId: event.pointerId,
          id,
          startClientY: event.clientY,
          lastClientY: event.clientY,
          startFloors: 1,
          lastFloors: 1,
          existed: false,
          color: props.buildColor,
        };
        return;
      }

      if (props.tool === "path") {
        const command: VillageCommand = { type: "draw_path", cells: [cell] };
        props.onDispatch(command);
        strokeRef.current = { kind: "path", pointerId: event.pointerId, cells: [cell] };
        return;
      }

      if (props.tool === "wall") {
        const command: VillageCommand = { type: "draw_wall", cells: [cell] };
        props.onDispatch(command);
        strokeRef.current = {
          kind: "paint",
          pointerId: event.pointerId,
          tool: "wall",
          last: cell,
          painted: new Set([tileKey(cell.gx, cell.gz)]),
        };
        return;
      }

      if (props.tool === "terra") {
        paintTerra([cell], props.terraBrush, props.onDispatch);
        strokeRef.current = {
          kind: "paint",
          pointerId: event.pointerId,
          tool: "terra",
          last: cell,
          painted: new Set([tileKey(cell.gx, cell.gz)]),
        };
        return;
      }

      eraseCell(cell);
      strokeRef.current = {
        kind: "paint",
        pointerId: event.pointerId,
        tool: "erase",
        last: cell,
        painted: new Set([tileKey(cell.gx, cell.gz)]),
      };
    },
    [eraseCell, hover]
  );

  useEffect(() => {
    const element = glRef.current.domElement;
    const onCanvasDown = (event: PointerEvent) => {
      if (event.pointerType !== "touch") return;
      pointersRef.current.add(event.pointerId);
      if (pointersRef.current.size > 1) {
        tapCandidateRef.current = null;
        cancelStroke(null);
      }
    };
    const onCanvasUp = (event: PointerEvent) => {
      if (event.pointerType !== "touch") return;
      pointersRef.current.delete(event.pointerId);
    };
    element.addEventListener("pointerdown", onCanvasDown, true);
    element.addEventListener("pointerup", onCanvasUp, true);
    element.addEventListener("pointercancel", onCanvasUp, true);

    const onMove = (event: PointerEvent) => {
      const tap = tapCandidateRef.current;
      if (tap && event.pointerId === tap.pointerId) {
        const travel = Math.hypot(event.clientX - tap.clientX, event.clientY - tap.clientY);
        if (travel > tap.moved) tap.moved = travel;
      }
      const stroke = strokeRef.current;
      if (!stroke || event.pointerId !== stroke.pointerId) return;
      const cell = projectCell(event, cameraRef.current, glRef.current.domElement);
      if (!cell) {
        hover(null);
        if (stroke.kind === "build") stroke.lastClientY = event.clientY;
        return;
      }
      moveStroke(cell, event.clientY);
    };
    const onUp = (event: PointerEvent) => {
      pointersRef.current.delete(event.pointerId);
      finishTap(event);
      endStroke(event.pointerId, event.clientY, true);
    };
    const onCancel = (event: PointerEvent) => {
      pointersRef.current.delete(event.pointerId);
      discardTap(event.pointerId);
      cancelStroke(event.pointerId);
    };
    const onBlur = () => {
      pointersRef.current.clear();
      tapCandidateRef.current = null;
      const stroke = strokeRef.current;
      if (!stroke) return;
      cancelStroke(stroke.pointerId);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("blur", onBlur);
    return () => {
      element.removeEventListener("pointerdown", onCanvasDown, true);
      element.removeEventListener("pointerup", onCanvasUp, true);
      element.removeEventListener("pointercancel", onCanvasUp, true);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("blur", onBlur);
    };
  }, [cancelStroke, discardTap, endStroke, finishTap, hover, moveStroke]);

  const onPointerDown = useCallback(
    (event: ThreeEvent<PointerEvent>) => {
      pointersRef.current.add(event.pointerId);
      if (pointersRef.current.size !== 1) {
        tapCandidateRef.current = null;
        cancelStroke(null);
        return;
      }
      const props = propsRef.current;
      const playMode = props.world.mode === "flow";
      const pickFacade=painted&&(playMode?!props.selectedCard:props.tool==="build"||props.tool==="erase");
      const cell = (pickFacade?facadeCell(props.world,cameraRef.current,event.point):null)??worldXZToGrid(event.point.x, event.point.z);
      if (
        event.button === 2 &&
        event.pointerType !== "touch" &&
        playMode &&
        props.selectedCard
      ) {
        tapCandidateRef.current = {
          pointerId: event.pointerId,
          clientX: event.clientX,
          clientY: event.clientY,
          cell,
          kind: "deselect",
          moved: 0,
        };
        return;
      }
      if (event.pointerType !== "touch" && event.button !== 0) return;
      if (playMode) {
        const card = props.selectedCard ?? null;
        if (!card) {
          tapCandidateRef.current = {
            pointerId: event.pointerId,
            clientX: event.clientX,
            clientY: event.clientY,
            cell,
            kind: "inspect",
            moved: 0,
          };
          if (cell) hover(cell);
          return;
        }
        const brush = BRUSH_CARD_KINDS.has(card.kind);
        const key = cell ? tileKey(cell.gx, cell.gz) : null;
        const valid = key !== null && (props.validCardCells?.has(key) ?? false);
        if (brush) {
          if (!cell || !valid) {
            if (cell) hover(cell);
            return;
          }
          tapCandidateRef.current = null;
          event.stopPropagation();
          startStroke(cell, event);
          return;
        }
        tapCandidateRef.current = {
          pointerId: event.pointerId,
          clientX: event.clientX,
          clientY: event.clientY,
          cell,
          kind: "play",
          moved: 0,
        };
        if (cell) hover(cell);
        return;
      }
      if (!cell) return;
      event.stopPropagation();
      startStroke(cell, event);
    },
    [cancelStroke, hover, startStroke,painted]
  );

  const onPointerMove = useCallback(
    (event: ThreeEvent<PointerEvent>) => {
      if (strokeRef.current) return;
      if (event.pointerType === "touch" && pointersRef.current.size > 1) return;
      hover(worldXZToGrid(event.point.x, event.point.z));
    },
    [hover]
  );

  const onPointerUp = useCallback(
    (event: ThreeEvent<PointerEvent>) => {
      pointersRef.current.delete(event.pointerId);
      finishTap(event);
      endStroke(event.pointerId, event.clientY, true);
    },
    [endStroke, finishTap]
  );

  const onPointerLeave = useCallback(() => {
    if (strokeRef.current) return;
    hover(null);
  }, [hover]);

  return (
    <>
      <mesh
        name="village-interaction-plane"
        rotation={FLAT_ROTATION}
        position={[0, 0.28, 0]}
        raycast={raycastVillagePlane}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerLeave}
      >
        <planeGeometry args={[20, 20]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {peerCursors.map((peer) => (
        <PeerCursorMark key={peer.clientId} peer={peer} world={world} />
      ))}
    </>
  );
}
