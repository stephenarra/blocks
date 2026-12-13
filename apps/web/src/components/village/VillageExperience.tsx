import { StoryViewButton } from "./StoryViewButton";
import { useCallback, useEffect, useRef, useState } from "react";
import { DAY_DURATION_SEC, type GridCoord, type VillageThreatBuoy } from "@blocks/core";
import type { VillageCameraCommand } from "@/components/village/VillageCamera";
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
    playKitCards,
    selectedCard,
    selectedCardId,
    selectCard,
    cycleCard,
    validCardCells,
    playCardAt,
    inspectedCell,
    setInspectedCell,
    upgradeBuildingAt,
    dawnBanner,
    ringDuskBell,
    dawnBoonChoices,
    pickDawnBoon,
    victoryReached,
    continueEndless,
    restartPlayRun,
    breachBanner,
  } = useVillageStore(roomId);

  const [story, setStory] = useState(false);
  const cottages = Object.values(world.buildings).filter(b => b.kind === "cottage");
  const subject = cottages.find(b => b.gx === inspectedCell?.gx && b.gz === inspectedCell?.gz) ?? cottages[0];
  const canRead = !!subject && !simState.combat.gameOver && !victoryReached && dawnBoonChoices === null;
  useEffect(() => {
    if (!canRead) setStory(false);
  }, [canRead]);
  const [painted,setPainted]=useState(true);
  const [forecastOpen, setForecastOpen] = useState(false);
  const cameraCommandIdRef = useRef(0);
  const jamCursorRef = useRef(0);
  const [cameraCommand, setCameraCommand] = useState<VillageCameraCommand | null>(null);

  const pushCamera = useCallback((command: VillageCameraCommand) => {
    setCameraCommand(command);
  }, []);

  const clearCardSelection = useCallback(() => {
    selectCard(null);
  }, [selectCard]);

  const onSelectThreatBuoy = useCallback((_buoy: VillageThreatBuoy) => {
    setForecastOpen(true);
  }, []);

  const onFocusJam = useCallback(() => {
    const jams = diagnostics.bottlenecks;
    if (jams.length === 0) return;
    const index = jamCursorRef.current % jams.length;
    jamCursorRef.current = index + 1;
    const jam = jams[index];
    if (!jam) return;
    selectCard(null);
    setInspectedCell({ gx: jam.gx, gz: jam.gz });
    cameraCommandIdRef.current += 1;
    pushCamera({
      id: cameraCommandIdRef.current,
      type: "focus_cell",
      gx: jam.gx,
      gz: jam.gz,
    });
  }, [diagnostics.bottlenecks, pushCamera, selectCard, setInspectedCell]);

  const onLocateBreach = useCallback(
    (gx: number, gz: number) => {
      cameraCommandIdRef.current += 1;
      pushCamera({
        id: cameraCommandIdRef.current,
        type: "focus_cell",
        gx,
        gz,
      });
    },
    [pushCamera]
  );

  const onRotateCamera = useCallback(
    (deltaRadians: number) => {
      cameraCommandIdRef.current += 1;
      pushCamera({
        id: cameraCommandIdRef.current,
        type: "rotate_step",
        deltaRadians,
      });
    },
    [pushCamera]
  );

  const onResetCamera = useCallback(() => {
    cameraCommandIdRef.current += 1;
    pushCamera({ id: cameraCommandIdRef.current, type: "reset" });
  }, [pushCamera]);

  const dayProgress =
    world.mode === "flow" && world.timeOfDay === "day"
      ? Math.min(1, Math.max(0, deckState.dayElapsed / DAY_DURATION_SEC))
      : undefined;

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
      if (story) {
        if (event.key === "Escape") setStory(false);
        return;
      }
      if (isTypingTarget(event.target)) return;
      const runOver = world.mode === "flow" && simState.combat.gameOver;
      if (dawnBoonChoices !== null || runOver || victoryReached) return;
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
      if (event.key === "Escape") {
        if (world.mode === "flow") selectCard(null);
        setInspectedCell(null);
        return;
      }
      if (event.shiftKey) return;
      if (world.mode === "flow") {
        const cardDigit = /^Digit([1-9])$/.exec(event.code);
        if (!cardDigit) return;
        const card = playKitCards[Number(cardDigit[1]) - 1];
        if (card) selectCard(selectedCardId === card.id ? null : card.id);
        return;
      }
      if (event.code === "KeyT") {
        if (event.repeat) return;
        event.preventDefault();
        dispatch({
          type: "set_time_of_day",
          timeOfDay: world.timeOfDay === "day" ? "dusk" : "day",
        });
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
    story,
    dawnBoonChoices,
    dispatch,
    playKitCards,
    redo,
    selectCard,
    selectedCardId,
    setInspectedCell,
    setSpeed,
    setTool,
    simState.combat.gameOver,
    speed,
    undo,
    victoryReached,
    world.mode,
    world.timeOfDay,
  ]);

  return (
    <div className="fixed inset-0 touch-none select-none overflow-hidden overscroll-none">
      <h1 className="sr-only">Cozy village diorama</h1>
      <VillageScene painted={painted} storySubject={story ? subject : undefined}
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
        onInspectCell={setInspectedCell}
        dayProgress={dayProgress}
        cameraCommand={cameraCommand}
        onClearCardSelection={clearCardSelection}
        onSelectThreatBuoy={onSelectThreatBuoy}
      />
      {story ? (
        <div className="absolute left-4 top-4 z-50">
          <StoryViewButton active onClick={() => setStory(false)} />
        </div>
      ) : <VillageHUD onStoryView={painted && canRead ? () => setStory(true) : undefined} painted={painted} onTogglePaint={()=>setPainted(p=>!p)}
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
        playKitCards={playKitCards}
        selectedCardId={selectedCardId}
        onSelectCard={selectCard}
        onCycleCard={cycleCard}
        onRingDuskBell={ringDuskBell}
        dawnBanner={dawnBanner}
        breachBanner={breachBanner}
        onLocateBreach={onLocateBreach}
        onFocusJam={onFocusJam}
        onRotateCamera={onRotateCamera}
        onResetCamera={onResetCamera}
        world={world}
        simState={simState}
        inspectedCell={inspectedCell}
        setInspectedCell={setInspectedCell}
        upgradeBuildingAt={upgradeBuildingAt}
        dawnBoonChoices={dawnBoonChoices}
        onPickDawnBoon={pickDawnBoon}
        victoryReached={victoryReached}
        onContinueEndless={continueEndless}
        forecastOpen={forecastOpen}
        onForecastOpenChange={setForecastOpen}
        onRestartRun={restartPlayRun}
        onSwitchToSandbox={() => dispatch({ type: "set_mode", mode: "sandbox" })}
      />}
    </div>
  );
}

export default VillageExperience;
