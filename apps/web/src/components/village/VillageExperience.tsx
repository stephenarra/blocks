import { useCallback, useEffect, useRef } from "react";
import type { GridCoord } from "@blocks/core";
import { VillageHUD } from "@/components/village/VillageHUD";
import { VillageScene } from "@/components/village/VillageScene";
import { useVillageStore, type VillageTool } from "@/components/village/useVillageStore";

const TOOL_KEYS: VillageTool[] = ["path", "build", "wall", "terra", "erase"];

const isTypingTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
};

export interface VillageExperienceProps {
  roomId?: string | null;
}

export function VillageExperience({ roomId = null }: VillageExperienceProps) {
  const {
    world,
    features,
    simState,
    simStateRef,
    diagnostics,
    tool,
    setTool,
    buildKind,
    setBuildKind,
    buildColor,
    setBuildColor,
    terraBrush,
    setTerraBrush,
    speed,
    setSpeed,
    hoveredCell,
    setHoveredCell,
    broadcastCursor,
    peerCursors,
    peerCount,
    connectionStatus,
    canUndo,
    canRedo,
    dispatch,
    undo,
    redo,
    deckState,
    selectedCard,
    selectedCardId,
    selectCard,
    cycleCard,
    validCardCells,
    playCardAt,
  } = useVillageStore(roomId);

  const isDrawingRef = useRef(false);

  const onHoverCell = useCallback(
    (cell: GridCoord | null) => {
      setHoveredCell(cell);
      broadcastCursor(cell);
    },
    [broadcastCursor, setHoveredCell]
  );

  useEffect(() => {
    return () => {
      broadcastCursor(null);
    };
  }, [broadcastCursor]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return;
      const meta = event.metaKey || event.ctrlKey;
      if (meta && event.key.toLowerCase() === "z" && !event.shiftKey) {
        event.preventDefault();
        undo();
        return;
      }
      if (
        (meta && event.shiftKey && event.key.toLowerCase() === "z") ||
        (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === "y")
      ) {
        event.preventDefault();
        redo();
        return;
      }
      if (meta || event.altKey) return;
      if (event.code === "Space") {
        if (event.repeat) return;
        event.preventDefault();
        setSpeed(speed === 0 ? 1 : 0);
        return;
      }
      if (event.key.toLowerCase() === "d") {
        if (event.repeat) return;
        event.preventDefault();
        dispatch({
          type: "set_time_of_day",
          timeOfDay: world.timeOfDay === "day" ? "dusk" : "day",
        });
        return;
      }
      if (event.key === "Escape") {
        if (world.mode === "flow") selectCard(null);
        return;
      }
      if (event.shiftKey) return;
      if (world.mode === "flow") {
        if (event.code === "KeyR") {
          if (event.repeat) return;
          event.preventDefault();
          if (selectedCardId) cycleCard(selectedCardId);
          return;
        }
        const cardDigit = /^Digit([1-3])$/.exec(event.code);
        if (!cardDigit) return;
        const card = deckState.hand[Number(cardDigit[1]) - 1];
        if (card) selectCard(card.id);
        return;
      }
      const digit = /^Digit([1-5])$/.exec(event.code);
      const index = digit ? Number(digit[1]) - 1 : -1;
      const nextTool = TOOL_KEYS[index];
      if (nextTool) setTool(nextTool);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    cycleCard,
    deckState.hand,
    dispatch,
    redo,
    selectCard,
    selectedCardId,
    setSpeed,
    setTool,
    speed,
    undo,
    world.mode,
    world.timeOfDay,
  ]);

  return (
    <div className="fixed inset-0 touch-none select-none overflow-hidden overscroll-none">
      <h1 className="sr-only">Cozy village diorama</h1>
      <VillageScene
        world={world}
        features={features}
        simState={simState}
        simStateRef={simStateRef}
        tool={tool}
        buildKind={buildKind}
        buildColor={buildColor}
        terraBrush={terraBrush}
        hoveredCell={hoveredCell}
        peerCursors={peerCursors}
        isDrawingRef={isDrawingRef}
        onHoverCell={onHoverCell}
        onDispatch={dispatch}
        selectedCard={selectedCard}
        validCardCells={validCardCells}
        onPlayCardAt={playCardAt}
      />
      <VillageHUD
        roomId={roomId}
        tool={tool}
        setTool={setTool}
        buildKind={buildKind}
        setBuildKind={setBuildKind}
        buildColor={buildColor}
        setBuildColor={setBuildColor}
        terraBrush={terraBrush}
        setTerraBrush={setTerraBrush}
        speed={speed}
        setSpeed={setSpeed}
        mode={world.mode}
        timeOfDay={world.timeOfDay}
        diagnostics={diagnostics}
        peerCount={peerCount}
        connectionStatus={connectionStatus}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        onDispatch={dispatch}
        deckState={deckState}
        selectedCardId={selectedCardId}
        servedCount={simState.servedCount}
        onSelectCard={selectCard}
        onCycleCard={cycleCard}
      />
    </div>
  );
}

export default VillageExperience;
