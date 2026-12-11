import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Button } from "@ui-sdk/react/button";
import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import {
  ArrowRight,
  ArrowUpRight,
  Box,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Cloud,
  Compass,
  Eraser,
  Feather,
  Flame,
  FlipHorizontal2,
  Gauge,
  Loader2,
  Play,
  Rocket,
  RotateCcw,
  Shield,
  Snowflake,
  Sparkles,
  Trash2,
  Trophy,
  Undo2,
  Waves,
  Wind,
  Wrench,
  Zap,
} from "lucide-react";
import {
  AIR_PRESETS,
  analyzeContraption,
  analyzePhysicsCoach,
  applyCoachPatchToParts,
  buildContraptionFromPrompt,
  coordKey,
  createBlankCoreParts,
  createSpaceflightStarterParts,
  createTrialStarterParts,
  DEFAULT_LAYER_ID,
  dockPolicy,
  encodeSceneState,
  getExperienceProfile,
  normalizePartsToFloor,
  getProvingTrial,
  GRAVITY_PRESETS,
  GRIP_PRESETS,
  LITE_MAX_PARTS,
  LITE_PART_SPECS,
  LITE_PLACEABLE_PARTS,
  PROVING_TRIALS,
  removeLitePartAndPrune,
  sceneFromParts,
  WIND_PRESETS,
  type LitePartKind,
  type LiteSocket,
  type Part,
  type PhysicsCoachPatch,
  type Position,
  type ProvingTrialId,
} from "@blocks/core";
import { getLitePartGeometry, useSceneDocument } from "@/components/viewport";
import { LiteCanvas, type LiteCameraView } from "@/components/lite/LiteCanvas";
import type {
  PilotControls,
  ProvingSimSnapshot,
} from "@/simulation/provingGroundSim";
import { useWorkshopDrafts } from "@/components/workshop/WorkshopDrafts";
import { WorkshopNavigation } from "@/components/workshop/WorkshopNavigation";
import { FloatingDock } from "@/components/layout/FloatingDock";
import { VariantsSheet } from "@/components/layout/VariantsSheet";
import { HoldButton } from "@/components/shared/HoldButton";
import { ToolbarSeparator } from "@ui-sdk/react/toolbar";
import { api } from "@/utils/api";
import { signInApp } from "@/lib/auth-client";
import {
  playEraseSound,
  playLaunchSound,
  playSnapSound,
  playUndoSound,
} from "@/lib/sound";

import styles from "./LiteWorkspace.module.css";

const RocketRun = dynamic(
  () => import("@/components/workshop/RocketRun").then((module) => module.RocketRun),
  {
    ssr: false,
    loading: () => (
      <div role="status" className="grid h-[100dvh] place-items-center bg-slate-950 text-sky-200">
        Loading Rocket Run…
      </div>
    ),
  }
);

const PENDING_STUDIO_HANDOFF_KEY = "blocks:pending_studio_handoff";

interface CanyonAttempt {
  conditions: string;
  route: Position[];
  distance: number;
  sideways: number;
}

const TRIALS_DOCK_POLICY = dockPolicy(getExperienceProfile("lite"));

const PART_ICONS: Record<LitePartKind, React.ReactNode> = {
  cockpit: <Sparkles className="h-4 w-4" />,
  cube: <Box className="h-4 w-4" />,
  wedge: <Shield className="h-4 w-4" />,
  wheel: <Circle className="h-4 w-4" />,
  wing: <Feather className="h-4 w-4" />,
  pontoon: <Waves className="h-4 w-4" />,
  thruster: <Flame className="h-4 w-4" />,
  bumper: <Zap className="h-4 w-4" />,
};

export const LiteWorkspace: React.FC<{ initialSpaceflight?: boolean }> = ({
  initialSpaceflight = false,
}) => {
  const router = useRouter();
  const { data: session } = useSession();
  const createModelMutation = api.model.create.useMutation();
  const [openingStudio, setOpeningStudio] = useState(false);

  const {
    trial: [trialId, setTrialId],
    trialBuilds: [buildsByTrial, setBuildsByTrial],
    trialEnvironments: [envByTrial, setEnvByTrial],
    wonTrials: [wonTrials, setWonTrials],
  } = useWorkshopDrafts();
  const [phase, setPhase] = useState<"build" | "run" | "rocket">("build");
  const [spaceflight, setSpaceflight] = useState(initialSpaceflight);
  const [stageMenuOpen, setStageMenuOpen] = useState(false);
  const [cameraView, setCameraView] = useState<LiteCameraView>("pad");
  const [activePartKind, setActivePartKind] = useState<LitePartKind>("wedge");
  const [removeMode, setRemoveMode] = useState(false);
  const [mirrorX, setMirrorX] = useState(true);
  const [runNonce, setRunNonce] = useState(0);
  const [simSnap, setSimSnap] = useState<ProvingSimSnapshot | null>(null);
  const [boostActive, setBoostActive] = useState(false);
  const [hoveredCoachPatchId, setHoveredCoachPatchId] = useState<string | null>(null);
  const [promptOpen, setPromptOpen] = useState(false);
  const [promptInput, setPromptInput] = useState("");
  const [promptStatus, setPromptStatus] = useState<string | null>(null);
  const [lastCanyonAttempt, setLastCanyonAttempt] = useState<CanyonAttempt | null>(null);
  const [canyonResult, setCanyonResult] = useState<CanyonAttempt | null>(null);
  const canyonRecording = useRef<CanyonAttempt | null>(null);

  const pilotControlsRef = useRef<PilotControls>({
    boost: false,
    steer: 0,
    pitch: 0,
  });

  const draft = buildsByTrial[trialId];
  const starter = useMemo(
    () => spaceflight ? createSpaceflightStarterParts() : createTrialStarterParts(trialId),
    [spaceflight, trialId]
  );
  const {
    doc,
    parts,
    replaceParts,
    undo,
    redo,
    canUndo,
    canRedo,
  } = useSceneDocument(() => sceneFromParts(draft ?? starter), {
    maxHistory: 25,
  });

  const contextKey = `${trialId}:${spaceflight}`;
  const prevContextKeyRef = useRef(contextKey);
  useEffect(() => {
    if (prevContextKeyRef.current === contextKey) return;
    prevContextKeyRef.current = contextKey;
    replaceParts(buildsByTrial[trialId] ?? starter, { recordHistory: false });
  }, [contextKey, buildsByTrial, trialId, starter, replaceParts]);

  const trial = useMemo(() => getProvingTrial(trialId), [trialId]);
  const courseName = spaceflight ? "Spaceflight" : trial.name;
  const environment = envByTrial[trialId];
  const previousCanyonAttempt = trialId === "canyon_jump" ? lastCanyonAttempt : null;
  const sameConditions = previousCanyonAttempt?.conditions === canyonResult?.conditions;
  const diagnostics = useMemo(
    () => analyzeContraption(parts, environment),
    [parts, environment]
  );

  const coachReport = useMemo(() => {
    if (phase !== "run" || !simSnap || simSnap.status === "running") {
      return null;
    }
    return analyzePhysicsCoach(parts, {
      telemetry: simSnap.telemetry,
      environment,
    });
  }, [phase, simSnap, parts, environment]);

  const highlightedPartIds = useMemo(() => {
    if (!coachReport) return undefined;
    if (hoveredCoachPatchId) {
      const activePatch = coachReport.patches.find(
        (p) => p.id === hoveredCoachPatchId
      );
      if (activePatch && activePatch.highlightPartIds.length > 0) {
        return activePatch.highlightPartIds;
      }
    }
    return coachReport.offendingPartIds.length > 0
      ? coachReport.offendingPartIds
      : undefined;
  }, [coachReport, hoveredCoachPatchId]);

  const cycleGravity = useCallback(() => {
    setEnvByTrial((prev) => {
      const cur = prev[trialId];
      const idx = GRAVITY_PRESETS.findIndex(
        (p) => Math.abs(p.value - cur.gravity) < 1.5
      );
      const next = GRAVITY_PRESETS[(idx + 1) % GRAVITY_PRESETS.length]!;
      return { ...prev, [trialId]: { ...cur, gravity: next.value } };
    });
    if (phase === "run") setRunNonce((n) => n + 1);
  }, [trialId, phase, setEnvByTrial]);

  const cycleWind = useCallback(() => {
    setEnvByTrial((prev) => {
      const cur = prev[trialId];
      const idx = WIND_PRESETS.findIndex(
        (p) =>
          Math.abs(p.value[0] - cur.wind[0]) < 1 &&
          Math.abs(p.value[2] - cur.wind[2]) < 1
      );
      const next = WIND_PRESETS[(idx + 1) % WIND_PRESETS.length]!;
      return { ...prev, [trialId]: { ...cur, wind: [...next.value] } };
    });
    if (phase === "run") setRunNonce((n) => n + 1);
  }, [trialId, phase, setEnvByTrial]);

  const cycleAir = useCallback(() => {
    setEnvByTrial((prev) => {
      const cur = prev[trialId];
      const idx = AIR_PRESETS.findIndex(
        (p) => Math.abs(p.value - cur.airDensity) < 0.35
      );
      const next = AIR_PRESETS[(idx + 1) % AIR_PRESETS.length]!;
      return { ...prev, [trialId]: { ...cur, airDensity: next.value } };
    });
    if (phase === "run") setRunNonce((n) => n + 1);
  }, [trialId, phase, setEnvByTrial]);

  const cycleGrip = useCallback(() => {
    setEnvByTrial((prev) => {
      const cur = prev[trialId];
      const idx = GRIP_PRESETS.findIndex(
        (p) => Math.abs(p.value - cur.surfaceFriction) < 0.2
      );
      const next = GRIP_PRESETS[(idx + 1) % GRIP_PRESETS.length]!;
      return { ...prev, [trialId]: { ...cur, surfaceFriction: next.value } };
    });
    if (phase === "run") setRunNonce((n) => n + 1);
  }, [trialId, phase, setEnvByTrial]);

  const setCurrentParts = useCallback(
    (next: Record<string, Part>) => {
      replaceParts(next, { recordHistory: true });
      setBuildsByTrial((previous) => ({ ...previous, [trialId]: next }));
    },
    [replaceParts, trialId, setBuildsByTrial]
  );

  const handleClearToCore = useCallback(() => {
    playEraseSound();
    setCurrentParts(createBlankCoreParts());
  }, [setCurrentParts]);

  const handleApplyCoachPatch = useCallback(
    (patch: PhysicsCoachPatch) => {
      playSnapSound();
      const patched = applyCoachPatchToParts(parts, patch);
      setCurrentParts(patched);
      setHoveredCoachPatchId(null);
      setSimSnap(null);
      setCanyonResult(null);
      setRunNonce((n) => n + 1);
    },
    [parts, setCurrentParts]
  );

  const handleBuildFromPrompt = useCallback(
    (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed) return;
      playSnapSound();
      const result = buildContraptionFromPrompt(trimmed);
      setCurrentParts(result.parts);
      setPromptStatus(`${result.title} — ${result.summary}`);
      setPromptOpen(false);
    },
    [setCurrentParts]
  );

  const handleSelectTrial = useCallback((nextId: ProvingTrialId) => {
    setSpaceflight(false);
    setTrialId(nextId);
    setCanyonResult(null);
    setPhase("build");
    setSimSnap(null);
    pilotControlsRef.current = { boost: false, steer: 0, pitch: 0 };
    setBoostActive(false);
  }, [setTrialId]);

  const handleSnapSocket = useCallback(
    (socket: LiteSocket) => {
      const currentCount = Object.keys(parts).length;
      const spec = LITE_PART_SPECS[activePartKind];
      const next: Record<string, Part> = { ...parts };

      const addAt = (
        pos: [number, number, number],
        rot: [number, number, number]
      ) => {
        if (Object.keys(next).length >= LITE_MAX_PARTS) return;
        const key = coordKey(pos);
        // Prevent duplicate at same coord
        const exists = Object.values(next).some(
          (p) => coordKey(p.position) === key
        );
        if (exists) return;
        const id = `${activePartKind}_${Date.now()}_${Math.random()
          .toString(36)
          .slice(2, 6)}`;
        next[id] = {
          kind: activePartKind,
          position: pos,
          rotation: rot,
          color: spec.color,
          material: spec.material,
          layer: DEFAULT_LAYER_ID,
        };
      };

      if (currentCount >= LITE_MAX_PARTS) return;
      addAt(socket.position, socket.autoRotation);
      if (socket.mirrorPosition && socket.mirrorRotation) {
        addAt(socket.mirrorPosition, socket.mirrorRotation);
      }

      playSnapSound();
      setCurrentParts(normalizePartsToFloor(next));
    },
    [parts, activePartKind, setCurrentParts]
  );

  const handleRemovePart = useCallback(
    (partId: string) => {
      const target = parts[partId];
      if (!target || target.kind === "cockpit") return;

      let next = removeLitePartAndPrune(parts, partId);

      // If mirrorX is on, also remove the mirrored twin if it exists
      if (mirrorX && target.position[0] !== 0) {
        const mirrorKey = coordKey([
          -target.position[0],
          target.position[1],
          target.position[2],
        ]);
        const mirrorEntry = Object.entries(next).find(
          ([, p]) => coordKey(p.position) === mirrorKey
        );
        if (mirrorEntry && mirrorEntry[1].kind !== "cockpit") {
          next = removeLitePartAndPrune(next, mirrorEntry[0]);
        }
      }

      playEraseSound();
      setCurrentParts(next);
    },
    [parts, mirrorX, setCurrentParts]
  );

  const handleUndo = useCallback(() => {
    if (!canUndo) return;
    playUndoSound();
    if (undo()) {
      setBuildsByTrial((previous) => ({
        ...previous,
        [trialId]: { ...doc.getState().parts },
      }));
    }
  }, [canUndo, undo, trialId, setBuildsByTrial, doc]);

  const handleRedo = useCallback(() => {
    if (!canRedo) return;
    playUndoSound();
    if (redo()) {
      setBuildsByTrial((previous) => ({
        ...previous,
        [trialId]: { ...doc.getState().parts },
      }));
    }
  }, [canRedo, redo, trialId, setBuildsByTrial, doc]);

  const handleReset = useCallback(() => {
    if (draft === undefined) return;
    playUndoSound();
    replaceParts(starter, { recordHistory: true });
    setBuildsByTrial((previous) => ({ ...previous, [trialId]: undefined }));
  }, [draft, replaceParts, starter, setBuildsByTrial, trialId]);

  const handleLaunch = useCallback(() => {
    if (spaceflight) {
      setStageMenuOpen(false);
      playLaunchSound();
      setPhase("rocket");
      return;
    }
    if (phase === "run" && canyonResult) setLastCanyonAttempt(canyonResult);
    canyonRecording.current = trialId === "canyon_jump"
      ? { conditions: JSON.stringify(environment), route: [], distance: 0, sideways: 0 }
      : null;
    setCanyonResult(null);
    playLaunchSound();
    setStageMenuOpen(false);
    setSimSnap(null);
    setRunNonce((n) => n + 1);
    setPhase("run");
  }, [canyonResult, environment, phase, spaceflight, trialId]);

  const handleEditBuild = useCallback(() => {
    pilotControlsRef.current = { boost: false, steer: 0, pitch: 0 };
    setBoostActive(false);
    setPhase("build");
    setSimSnap(null);
    if (canyonResult) setLastCanyonAttempt(canyonResult);
    setCanyonResult(null);
  }, [canyonResult]);

  const handleSimSnapshot = useCallback(
    (snap: ProvingSimSnapshot) => {
      setSimSnap(snap);
      const recording = canyonRecording.current;
      if (snap.trialId === "canyon_jump" && recording) {
        const position = snap.contraption.position;
        const [startX, , startZ] = recording.route[0] ?? position;
        recording.route.push(position);
        recording.distance = Math.max(recording.distance, startZ - position[2]);
        recording.sideways = Math.max(recording.sideways, Math.abs(position[0] - startX));
        if (snap.status !== "running") {
          setCanyonResult(recording);
          canyonRecording.current = null;
        }
      }
      if (snap.status === "won") {
        setWonTrials((prev) =>
          prev[snap.trialId] ? prev : { ...prev, [snap.trialId]: true }
        );
      }
    },
    [setWonTrials]
  );

  const handleNextTrial = useCallback(() => {
    if (canyonResult) setLastCanyonAttempt(canyonResult);
    const idx = PROVING_TRIALS.findIndex((t) => t.id === trialId);
    const next = PROVING_TRIALS[(idx + 1) % PROVING_TRIALS.length]!;
    handleSelectTrial(next.id);
  }, [canyonResult, trialId, handleSelectTrial]);

  // Losslessly promote the current Studio Lite contraption into a full Studio scene
  const handleOpenInStudio = useCallback(async () => {
    if (openingStudio) return;
    setOpeningStudio(true);
    try {
      const studioProfile = getExperienceProfile("studio");
      const scene = sceneFromParts(parts, {
        workspaceMode: studioProfile.workspaceMode,
        bounds: studioProfile.defaultBounds,
      });
      const encoded = encodeSceneState(scene);
      const name = `${trial.name} Contraption`.slice(0, 64);

      if (!session?.user) {
        try {
          window.sessionStorage.setItem(
            PENDING_STUDIO_HANDOFF_KEY,
            JSON.stringify({ name, data: encoded })
          );
        } catch {
          // Ignore storage quota errors
        }
        await signInApp({ callbackUrl: `${getExperienceProfile("lite").route}?handoff=studio` });
        return;
      }

      const created = await createModelMutation.mutateAsync({
        name,
        data: encoded,
      });
      await router.push(`/m/${created.id}/edit`);
    } catch {
      setOpeningStudio(false);
    }
  }, [
    openingStudio,
    parts,
    trial.name,
    session?.user,
    createModelMutation,
    router,
  ]);

  // Complete any pending Lite → Studio handoff immediately after sign-in
  useEffect(() => {
    if (!session?.user || router.query.handoff !== "studio") return;
    let raw: string | null = null;
    try {
      raw = window.sessionStorage.getItem(PENDING_STUDIO_HANDOFF_KEY);
      if (raw) {
        window.sessionStorage.removeItem(PENDING_STUDIO_HANDOFF_KEY);
      }
    } catch {
      return;
    }
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as { name?: string; data?: string };
      if (!parsed.data) return;
      setOpeningStudio(true);
      void createModelMutation
        .mutateAsync({
          name: parsed.name || "Lite Contraption",
          data: parsed.data,
        })
        .then((created) => router.push(`/m/${created.id}/edit`))
        .catch(() => setOpeningStudio(false));
    } catch {
      // Ignore malformed handoff payloads
    }
  }, [session?.user, router, createModelMutation]);

  // Keyboard shortcuts: WASD / Arrows = 3D Pilot, Space = Boost/Launch, Esc = Edit Build
  useEffect(() => {
    if (phase === "rocket") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        if (e.target instanceof HTMLElement &&
            e.target.closest("button, a, input, select, textarea, [contenteditable]")) return;
        e.preventDefault();
        if (phase === "run") {
          pilotControlsRef.current.boost = true;
          setBoostActive(true);
        } else {
          handleLaunch();
        }
      } else if (e.code === "Escape" && phase === "run") {
        handleEditBuild();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && phase === "build") {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y" && phase === "build") {
        e.preventDefault();
        handleRedo();
      } else if (phase === "run") {
        const k = e.key.toLowerCase();
        if (k === "a" || e.key === "ArrowLeft") pilotControlsRef.current.steer = -1;
        if (k === "d" || e.key === "ArrowRight") pilotControlsRef.current.steer = 1;
        if (k === "w" || e.key === "ArrowUp") pilotControlsRef.current.pitch = 1;
        if (k === "s" || e.key === "ArrowDown") pilotControlsRef.current.pitch = -1;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        pilotControlsRef.current.boost = false;
        setBoostActive(false);
      }
      const k = e.key.toLowerCase();
      if (
        (k === "a" || e.key === "ArrowLeft") &&
        pilotControlsRef.current.steer < 0
      ) {
        pilotControlsRef.current.steer = 0;
      }
      if (
        (k === "d" || e.key === "ArrowRight") &&
        pilotControlsRef.current.steer > 0
      ) {
        pilotControlsRef.current.steer = 0;
      }
      if (
        (k === "w" || e.key === "ArrowUp") &&
        pilotControlsRef.current.pitch > 0
      ) {
        pilotControlsRef.current.pitch = 0;
      }
      if (
        (k === "s" || e.key === "ArrowDown") &&
        pilotControlsRef.current.pitch < 0
      ) {
        pilotControlsRef.current.pitch = 0;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [phase, handleLaunch, handleEditBuild, handleUndo, handleRedo]);

  if (phase === "rocket") {
    return (
      <RocketRun
        parts={parts}
        attachment="faces"
        getGeometry={getLitePartGeometry}
        onExit={handleEditBuild}
      />
    );
  }

  return (
    <div data-touch-chrome="" className={`${styles.workshop} relative h-[100dvh] w-full overflow-hidden`}>
      {/* Full-Bleed 3D Canvas */}
      <LiteCanvas
        trialId={trialId}
        spaceflight={spaceflight}
        environment={environment}
        phase={phase}
        cameraView={cameraView}
        parts={parts}
        diagnostics={diagnostics}
        activePartKind={activePartKind}
        removeMode={removeMode}
        mirrorX={mirrorX}
        runNonce={runNonce}
        previousRoute={previousCanyonAttempt?.route}
        completedRoute={phase === "run" ? canyonResult?.route : undefined}
        highlightedPartIds={highlightedPartIds}
        pilotControlsRef={pilotControlsRef}
        onSnapSocket={handleSnapSocket}
        onRemovePart={handleRemovePart}
        onSimSnapshot={handleSimSnapshot}
      />

      {/* Top Floating Bar */}
      <div className={`${styles.header} pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-col items-center gap-2 p-3 sm:p-4`}>
        <div
          data-phase={phase}
          className={`${styles.panel} ${styles.instrumentBar} pointer-events-auto w-full max-w-4xl items-center gap-2 p-2`}
        >
          <div className="flex items-center gap-1.5">
            <WorkshopNavigation />
            <VariantsSheet side="bottom" className="shrink-0" />
          </div>

          <div className={`flex min-w-0 items-center ${phase === "build" ? "justify-start" : "justify-center"}`}>
            {phase === "build" ? (
              <button
                type="button"
                onClick={() => setStageMenuOpen((open) => !open)}
                aria-expanded={stageMenuOpen}
                className={`${styles.course} flex min-w-0 items-center gap-1 px-2.5 py-1.5 text-sm font-extrabold`}
                aria-label={`Choose course: ${courseName}`}
              >
                {!spaceflight && wonTrials[trial.id] && (
                  <Trophy className="h-3.5 w-3.5 text-amber-500" />
                )}
                <span className="truncate">{courseName}</span>
                {!spaceflight && Math.hypot(...environment.wind) > 0.5 && (
                  <span className="hidden items-center gap-0.5 rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 sm:inline-flex">
                    <Wind className="h-2.5 w-2.5" />
                    Wind
                  </span>
                )}
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 text-slate-600 transition-transform ${
                    stageMenuOpen ? "rotate-180" : ""
                  }`}
                />
              </button>
            ) : (
              <div className="flex min-w-0 items-center gap-2 text-xs font-semibold">
                <span className={`${styles.course} truncate px-2 py-1 text-[11px] font-bold`}>
                  {trial.name}
                </span>
                <span className="shrink-0 font-mono font-bold tabular-nums">
                  {(simSnap?.elapsed ?? 0).toFixed(1)}s / {trial.durationSec}s
                </span>
                <span className="hidden text-slate-300 sm:inline">•</span>
                <span className="hidden text-slate-600 sm:inline">
                  {(simSnap?.speed ?? 0).toFixed(1)} m/s
                </span>
                {trialId === "egg_drop" && (
                  <>
                    <span className="hidden text-slate-300 sm:inline">•</span>
                    <span className="hidden text-slate-600 sm:inline">
                      Peak {(simSnap?.peakImpactG ?? 0).toFixed(1)}G
                    </span>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Quick Build Actions */}
          <div className={`${styles.quickActions} flex items-center justify-end gap-1`}>
            {phase === "build" && (
              <>
                {!spaceflight && (
                  <button
                    type="button"
                    onClick={() =>
                      setCameraView((v) => (v === "pad" ? "scout" : "pad"))
                    }
                    aria-pressed={cameraView === "scout"}
                    className={`${styles.key} flex h-9 items-center gap-1 px-2.5 text-xs font-semibold`}
                    aria-label="Scout Course"
                    title="Toggle Focus Pad / Scout Course"
                  >
                    <Compass className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">
                      {cameraView === "scout" ? "Focus Pad" : "Scout"}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={!canUndo}
                  className={`${styles.key} flex h-9 w-9 items-center justify-center disabled:opacity-35`}
                  title="Undo"
                >
                  <Undo2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={handleClearToCore}
                  className={`${styles.key} flex h-9 items-center gap-1 px-2.5 text-xs font-semibold`}
                  title="Clear to Core only"
                >
                  <Eraser className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">Clear</span>
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  disabled={draft === undefined}
                  className={`${styles.key} flex h-9 items-center gap-1 px-2.5 text-xs font-semibold`}
                  title="Reset to Starter Contraption"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Reset</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleOpenInStudio()}
                  disabled={openingStudio}
                  data-primary="true"
                  aria-label="Open in Studio"
                  className={`${styles.key} flex h-9 items-center gap-1 px-2.5 text-xs font-semibold disabled:opacity-60`}
                  title="Promote this contraption losslessly into Full Studio"
                >
                  {openingStudio ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  )}
                  <span className="hidden md:inline">Studio</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Collapsible Stage & Conditions Popover (Build Mode) */}
        {phase === "build" && stageMenuOpen && (
          <div className={`${styles.panel} pointer-events-auto flex max-h-[40dvh] w-full max-w-md flex-col gap-2 overflow-y-auto p-2.5`}>
            <div className="grid grid-cols-2 gap-1.5">
              {PROVING_TRIALS.map((t) => {
                const active = !spaceflight && t.id === trialId;
                const won = Boolean(wonTrials[t.id]);
                return (
                  <Button
                    key={t.id}
                    onClick={() => {
                      handleSelectTrial(t.id);
                      setStageMenuOpen(false);
                    }}
                    aria-pressed={active}
                    className={`${styles.key} flex h-auto min-h-8 min-w-0 items-center justify-between gap-1.5 whitespace-normal px-2 text-left text-xs font-semibold`}
                  >
                    <span>{t.name}</span>
                    {won && <Trophy className="h-3 w-3 shrink-0 text-amber-400" />}
                  </Button>
                );
              })}
              <Button
                onClick={() => {
                  setSpaceflight(true);
                  setCameraView("pad");
                  setStageMenuOpen(false);
                }}
                aria-pressed={spaceflight}
                className={`${styles.key} flex h-auto min-h-8 min-w-0 items-center justify-between gap-1.5 whitespace-normal px-2 text-left text-xs font-semibold`}
              >
                Spaceflight
              </Button>
            </div>

            <div className="text-xs text-slate-600">{spaceflight ? "Fly your current build through the asteroid field." : trial.goalText}</div>

            {!spaceflight && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5 text-[11px] font-semibold">
                <span className="mr-1 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                  Conditions
                </span>
                <button
                  type="button"
                  onClick={cycleGravity}
                  className="flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-slate-700 transition hover:bg-slate-200"
                >
                  <Gauge className="h-3 w-3 text-indigo-500" />
                  <span>
                    {environment.gravity > -6
                      ? "Moon 0.4g"
                      : environment.gravity < -13
                      ? "Heavy 1.5g"
                      : "Earth 1g"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={cycleWind}
                  className={`flex items-center gap-1 rounded-full px-2.5 py-1 transition ${
                    Math.hypot(...environment.wind) > 0.5
                      ? "bg-sky-100 text-sky-800 hover:bg-sky-200"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  <Wind className="h-3 w-3 text-sky-500" />
                  <span>
                    {environment.wind[0] > 12
                      ? "Gale +X"
                      : environment.wind[0] > 1
                      ? "Crosswind"
                      : environment.wind[2] > 1
                      ? "Headwind"
                      : "Calm"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={cycleAir}
                  className="flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-slate-700 transition hover:bg-slate-200"
                >
                  <Cloud className="h-3 w-3 text-teal-500" />
                  <span>
                    {environment.airDensity < 0.5
                      ? "Thin Air"
                      : environment.airDensity > 1.8
                      ? "Thick Air"
                      : "Normal Air"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={cycleGrip}
                  className={`flex items-center gap-1 rounded-full px-2.5 py-1 transition ${
                    environment.surfaceFriction <= 0.25
                      ? "bg-cyan-100 text-cyan-800 hover:bg-cyan-200"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  <Snowflake className="h-3 w-3 text-cyan-500" />
                  <span>
                    {environment.surfaceFriction <= 0.25
                      ? "Icy Deck"
                      : environment.surfaceFriction >= 0.9
                      ? "High Grip"
                      : "Standard"}
                  </span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Calm 1-Line Readout (Build) or Live Stage Condition Dials (Run) */}
        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5">
          {phase === "build" ? (
            <div className={`${styles.readout} flex flex-wrap items-center justify-center gap-2 px-3.5 py-1 text-xs`}>
              <span className="font-mono font-semibold tabular-nums">
                {diagnostics.partCount}/{LITE_MAX_PARTS} · {diagnostics.totalMass}kg
                {!spaceflight && diagnostics.liftThrustCount > 0 && (
                  <> · Lift {diagnostics.liftTwr}×</>
                )}
              </span>
              <span className="text-slate-300">•</span>
              <span
                className={`font-medium ${
                  diagnostics.stability < 0.55
                    ? "text-rose-700"
                    : "text-emerald-600"
                }`}
              >
                {spaceflight ? "Steer around asteroids and protect the core." : diagnostics.tip}
              </span>
            </div>
          ) : (
            <div className={`${styles.readout} flex flex-wrap items-center justify-center gap-1 px-2.5 py-1 text-[11px] font-semibold`}>
              <button
                type="button"
                onClick={cycleGravity}
                className="flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-slate-700 transition hover:bg-slate-200"
                title="Tap to change Gravity and re-run"
              >
                <Gauge className="h-3 w-3 text-indigo-500" />
                <span>
                  {environment.gravity > -6
                    ? "Moon 0.4g"
                    : environment.gravity < -13
                    ? "Heavy 1.5g"
                    : "Earth 1g"}
                </span>
              </button>
              <button
                type="button"
                onClick={cycleWind}
                className={`flex items-center gap-1 rounded-full px-2 py-0.5 transition ${
                  Math.hypot(...environment.wind) > 0.5
                    ? "bg-sky-100 text-sky-800 hover:bg-sky-200"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
                title="Tap to change 3D Wind and re-run"
              >
                <Wind className="h-3 w-3 text-sky-500" />
                <span>
                  {environment.wind[0] > 12
                    ? "Gale +X"
                    : environment.wind[0] > 1
                    ? "Crosswind"
                    : environment.wind[2] > 1
                    ? "Headwind"
                    : "Calm"}
                </span>
              </button>
              <button
                type="button"
                onClick={cycleAir}
                className="flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-slate-700 transition hover:bg-slate-200"
                title="Tap to change Atmospheric Density and re-run"
              >
                <Cloud className="h-3 w-3 text-teal-500" />
                <span>
                  {environment.airDensity < 0.5
                    ? "Thin Air"
                    : environment.airDensity > 1.8
                    ? "Thick Air"
                    : "Normal Air"}
                </span>
              </button>
              <button
                type="button"
                onClick={cycleGrip}
                className={`flex items-center gap-1 rounded-full px-2 py-0.5 transition ${
                  environment.surfaceFriction <= 0.25
                    ? "bg-cyan-100 text-cyan-800 hover:bg-cyan-200"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
                title="Tap to change Surface Grip and re-run"
              >
                <Snowflake className="h-3 w-3 text-cyan-500" />
                <span>
                  {environment.surfaceFriction <= 0.25
                    ? "Icy Deck"
                    : environment.surfaceFriction >= 0.9
                    ? "High Grip"
                    : "Standard"}
                </span>
              </button>
            </div>
          )}
        </div>

        {!spaceflight && previousCanyonAttempt && !stageMenuOpen && !canyonResult && (
          <div className="flex justify-center">
            {phase === "build" ? (
              <Button
                onClick={() => setCameraView((view) => view === "scout" ? "pad" : "scout")}
                className={`${styles.readout} pointer-events-auto px-3 py-1.5 text-xs font-semibold`}
              >
                {cameraView === "scout" ? "Back to Build Pad" : "Review Last Route"}
              </Button>
            ) : (
              <span className={`${styles.readout} px-3 py-1 text-xs font-semibold`}>
                <span aria-hidden="true" className="mr-1.5 inline-block w-4 border-t-2 border-dashed border-violet-700 align-middle" />
                Last route
              </span>
            )}
          </div>
        )}
      </div>

      {/* Win / Fail Result Overlay Card */}
      {phase === "run" && simSnap && simSnap.status !== "running" && (
        <div className="pointer-events-none absolute inset-x-0 top-28 z-30 flex max-h-[calc(100dvh-13rem)] justify-center px-4">
          <div
            data-outcome={simSnap.status}
            className={`${styles.panel} ${styles.result} pointer-events-auto w-full max-w-md space-y-3 overflow-y-auto p-4`}
          >
            <div className="flex items-center gap-2 text-lg font-extrabold tracking-tight">
              {simSnap.status === "won" ? (
                <>
                  <Trophy className="h-5 w-5 text-emerald-600" />
                  <span>Trial Cleared!</span>
                </>
              ) : (
                <span>Not Quite — Tweak &amp; Retry!</span>
              )}
            </div>
            <p className="text-sm leading-snug opacity-90">
              {simSnap.outcomeReason}
            </p>
            {!!simSnap.debris.length && (
              <p className="text-sm font-semibold text-slate-800">
                {simSnap.debris.length} {simSnap.debris.length === 1 ? "part broke" : "parts broke"} off
              </p>
            )}
            {trialId === "canyon_jump" && canyonResult && (
              <div className="grid w-full grid-cols-2 gap-2 text-sm">
                {([
                  ["Forward reach", "distance"],
                  ["Sideways drift", "sideways"],
                ] as const).map(([label, metric]) => (
                  <div key={metric} className={`${styles.metric} px-3 py-2`}>
                    <div className="text-xs font-medium text-slate-600">{label}</div>
                    <div className="font-mono text-lg font-bold tabular-nums">
                      {canyonResult[metric].toFixed(1)} m
                    </div>
                    {previousCanyonAttempt && sameConditions && (
                      <div className="text-xs text-slate-600">
                        Last run {previousCanyonAttempt[metric].toFixed(1)} m
                      </div>
                    )}
                  </div>
                ))}
                {previousCanyonAttempt && !sameConditions && (
                  <p className="col-span-2 text-xs text-slate-700">Course conditions changed since the last run.</p>
                )}
              </div>
            )}
            {coachReport && coachReport.patches.length > 0 && (
              <div
                data-testid="physics-coach"
                className="space-y-2 rounded-xl border border-amber-300/70 bg-amber-50/90 p-3 text-left"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-amber-900">
                    <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                    Physics Coach
                  </span>
                  <span className="text-[11px] font-semibold text-amber-800">
                    1-tap fix &amp; re-test
                  </span>
                </div>
                <p className="text-xs font-semibold text-slate-900">
                  {coachReport.headline}
                </p>
                <p className="text-[11px] leading-snug text-slate-700">
                  {coachReport.summary}
                </p>
                <div className="flex flex-col gap-1.5 pt-0.5">
                  {coachReport.patches.map((patch) => (
                    <button
                      key={patch.id}
                      type="button"
                      onMouseEnter={() => setHoveredCoachPatchId(patch.id)}
                      onMouseLeave={() => setHoveredCoachPatchId(null)}
                      onFocus={() => setHoveredCoachPatchId(patch.id)}
                      onBlur={() => setHoveredCoachPatchId(null)}
                      onClick={() => handleApplyCoachPatch(patch)}
                      className="flex items-center justify-between gap-2 rounded-lg border border-amber-300 bg-white px-2.5 py-2 text-left text-xs font-bold text-slate-900 shadow-sm transition hover:border-amber-500 hover:bg-amber-50"
                    >
                      <span className="min-w-0">
                        <span className="block">{patch.title}</span>
                        <span className="block text-[10px] font-medium text-slate-500">
                          {patch.reason}
                        </span>
                      </span>
                      <span className="shrink-0 rounded-md bg-amber-500 px-2 py-1 text-[10px] font-extrabold text-white">
                        Apply &amp; Run
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="flex w-full items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleEditBuild}
                className={`${styles.key} flex flex-1 items-center justify-center gap-1.5 px-2 py-2.5 text-sm font-bold`}
              >
                <Wrench className="h-4 w-4" />
                <span>Tweak Build</span>
              </button>
              <button
                type="button"
                onClick={handleNextTrial}
                className={`${styles.action} flex flex-1 items-center justify-center gap-1.5 px-2 py-2.5 text-sm`}
              >
                <span>Next Trial</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Floating Dock */}
      <div className={`${styles.footer} pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col items-center gap-1.5 p-3 sm:p-4`}>
        {phase === "build" && (
          <div className="pointer-events-auto flex flex-col items-center gap-1.5">
            {promptOpen && (
              <form
                data-testid="prompt-cobuilder-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  handleBuildFromPrompt(promptInput);
                }}
                className={`${styles.panel} flex w-full max-w-lg flex-col gap-2 p-2.5`}
              >
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={promptInput}
                    onChange={(e) => setPromptInput(e.target.value)}
                    placeholder="e.g. shark car with a spinning saw and giant blue boosters"
                    aria-label="Describe a contraption to build"
                    className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className={`${styles.action} shrink-0 px-3 py-1.5 text-xs`}
                  >
                    Build
                  </button>
                </div>
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      handleBuildFromPrompt(
                        "shark car with a spinning saw on the front and giant blue boosters"
                      )
                    }
                    className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold text-sky-900 hover:bg-sky-200"
                  >
                    Shark Saw Car
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleBuildFromPrompt(
                        "battle bot with a flipper and hazard stripes"
                      )
                    }
                    className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900 hover:bg-amber-200"
                  >
                    Flipper Battle Bot
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleBuildFromPrompt(
                        "monster truck with horns, drill, and red flames"
                      )
                    }
                    className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-900 hover:bg-rose-200"
                  >
                    Horned Drill Rig
                  </button>
                </div>
              </form>
            )}
            <div className="flex items-center gap-1.5">
              <div className={`${styles.readout} px-2 py-1 text-center text-xs font-medium`}>
                {promptStatus
                  ? promptStatus
                  : removeMode
                    ? "Tap any part to pop it off • Drag sky to orbit"
                    : `${LITE_PART_SPECS[activePartKind].shortHint} • Tap blue dots to snap`}
              </div>
              <button
                type="button"
                onClick={() => setPromptOpen((open) => !open)}
                className={`${styles.key} flex items-center gap-1 px-2.5 py-1 text-xs font-bold`}
              >
                <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                <span>Quick Build</span>
              </button>
            </div>
          </div>
        )}

        {phase === "build" ? (
          <div className="flex w-full max-w-2xl items-center justify-center gap-2">
            <FloatingDock
              policy={TRIALS_DOCK_POLICY}
              placement="inline"
              pieces={
                <>
                  {LITE_PLACEABLE_PARTS.map((kind) => {
                    const spec = LITE_PART_SPECS[kind];
                    const selected = !removeMode && activePartKind === kind;
                    return (
                      <button
                        key={kind}
                        type="button"
                        onClick={() => {
                          setRemoveMode(false);
                          setActivePartKind(kind);
                        }}
                        aria-pressed={selected}
                        className={`${styles.partKey} flex min-w-14 shrink-0 flex-col items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-bold`}
                      >
                        <span
                          className={`${styles.partIcon} flex h-7 w-7 items-center justify-center`}
                          style={{
                            backgroundColor: spec.color,
                            color: kind === "wheel" || kind === "wedge" ? "#FFF9ED" : "#252039",
                          }}
                        >
                          {PART_ICONS[kind]}
                        </span>
                        <span>{spec.label}</span>
                      </button>
                    );
                  })}
                  {TRIALS_DOCK_POLICY.reveal.symmetry && (
                    <>
                      <ToolbarSeparator className="mx-0.5 h-6 w-px shrink-0 bg-slate-200" />
                      <button
                        type="button"
                        onClick={() => setMirrorX((m) => !m)}
                        className={`${styles.key} flex h-11 shrink-0 items-center gap-1 px-2.5 text-xs font-semibold`}
                        aria-label="Mirror Left/Right"
                        aria-pressed={mirrorX}
                        title="Mirror Left/Right"
                      >
                        <FlipHorizontal2 className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Mirror</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setRemoveMode((r) => !r)}
                    aria-pressed={removeMode}
                    className={`${styles.partKey} flex min-w-14 shrink-0 flex-col items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-bold`}
                  >
                    <span className="flex h-7 w-7 items-center justify-center">
                      <Trash2 className="h-4 w-4" />
                    </span>
                    <span>Pop</span>
                  </button>
                </>
              }
            />
            <button
              type="button"
              onClick={handleLaunch}
              className={`${styles.action} pointer-events-auto flex h-14 shrink-0 items-center gap-2 px-3 text-base sm:px-5`}
            >
              {spaceflight ? <Rocket className="size-5" /> : <Play className="size-5 fill-current" />}
              <span>{spaceflight ? "Launch" : "GO!"}</span>
            </button>
          </div>
        ) : (
          <div className={`${styles.panel} pointer-events-auto flex w-full max-w-2xl items-center justify-between gap-2 p-2`}>
            <div className="flex w-full items-center justify-between gap-1 sm:gap-2">
              <button
                type="button"
                onClick={handleEditBuild}
                aria-label="Edit Build"
                className={`${styles.key} flex h-13 items-center justify-center gap-1.5 px-2.5 py-3 text-xs font-bold sm:text-sm`}
              >
                <Wrench className="h-4 w-4" />
                <span className={styles.editLabel}>Edit</span>
              </button>

              {/* Touch / Mouse 3D Pilot Steer Controls */}
              <div className="flex items-center gap-1">
                <HoldButton
                  aria-label="Steer left"
                  onHoldStart={() => {
                    pilotControlsRef.current.steer = -1;
                  }}
                  onHoldEnd={() => {
                    pilotControlsRef.current.steer = 0;
                  }}
                  className={`${styles.key} flex h-13 w-10 items-center justify-center sm:w-11`}
                >
                  <ChevronLeft className="h-5 w-5" />
                </HoldButton>
                <HoldButton
                  aria-label="Steer right"
                  onHoldStart={() => {
                    pilotControlsRef.current.steer = 1;
                  }}
                  onHoldEnd={() => {
                    pilotControlsRef.current.steer = 0;
                  }}
                  className={`${styles.key} flex h-13 w-10 items-center justify-center sm:w-11`}
                >
                  <ChevronRight className="h-5 w-5" />
                </HoldButton>
              </div>

              {diagnostics.thrusterCount > 0 && (
                <HoldButton
                  onHoldStart={() => {
                    pilotControlsRef.current.boost = true;
                    setBoostActive(true);
                  }}
                  onHoldEnd={() => {
                    pilotControlsRef.current.boost = false;
                    setBoostActive(false);
                  }}
                  data-firing={boostActive}
                  className={`${styles.action} flex h-13 flex-1 items-center justify-center gap-2 px-2 py-3 text-sm`}
                >
                  <Flame className="h-5 w-5 fill-current" />
                  <span>BOOST</span>
                </HoldButton>
              )}

              <button
                type="button"
                onClick={handleLaunch}
                className={`${styles.key} flex h-13 items-center justify-center gap-1.5 px-2.5 py-3 text-xs font-bold sm:text-sm`}
                aria-label="Retry"
                title="Re-run Physics"
              >
                <RotateCcw className="h-4 w-4" />
                <span className="hidden sm:inline">Retry</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
