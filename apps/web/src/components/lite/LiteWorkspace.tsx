import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import {
  ArrowLeft,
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
  coordKey,
  createBlankCoreParts,
  createTrialStarterParts,
  DEFAULT_LAYER_ID,
  encodeSceneState,
  getExperienceProfile,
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
  type ProvingTrialId,
  type TrialEnvironment,
} from "@blocks/core";
import { LiteCanvas, type LiteCameraView } from "@/components/lite/LiteCanvas";
import type {
  PilotControls,
  ProvingSimSnapshot,
} from "@/simulation/provingGroundSim";
import { api } from "@/utils/api";
import { signInApp } from "@/lib/auth-client";
import {
  playEraseSound,
  playLaunchSound,
  playSnapSound,
  playUndoSound,
} from "@/lib/sound";

const PENDING_STUDIO_HANDOFF_KEY = "blocks:pending_studio_handoff";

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

export const LiteWorkspace: React.FC = () => {
  const router = useRouter();
  const { data: session } = useSession();
  const createModelMutation = api.model.create.useMutation();
  const [openingStudio, setOpeningStudio] = useState(false);

  const [trialId, setTrialId] = useState<ProvingTrialId>("battle_bots");
  const [phase, setPhase] = useState<"build" | "run">("build");
  const [stageMenuOpen, setStageMenuOpen] = useState(false);
  const [cameraView, setCameraView] = useState<LiteCameraView>("pad");
  const [activePartKind, setActivePartKind] = useState<LitePartKind>("wedge");
  const [removeMode, setRemoveMode] = useState(false);
  const [mirrorX, setMirrorX] = useState(true);
  const [runNonce, setRunNonce] = useState(0);
  const [simSnap, setSimSnap] = useState<ProvingSimSnapshot | null>(null);
  const [wonTrials, setWonTrials] = useState<Record<string, boolean>>({});
  const [boostActive, setBoostActive] = useState(false);

  const pilotControlsRef = useRef<PilotControls>({
    boost: false,
    steer: 0,
    pitch: 0,
  });

  // Remember each trial's custom contraption as you switch between them
  const [buildsByTrial, setBuildsByTrial] = useState<
    Record<ProvingTrialId, Record<string, Part>>
  >(() =>
    Object.fromEntries(
      PROVING_TRIALS.map((t) => [t.id, createTrialStarterParts(t.id)])
    ) as Record<ProvingTrialId, Record<string, Part>>
  );

  // Per-trial live environment overrides (defaults to each course's environment)
  const [envByTrial, setEnvByTrial] = useState<
    Record<ProvingTrialId, TrialEnvironment>
  >(() =>
    Object.fromEntries(
      PROVING_TRIALS.map((t) => [t.id, { ...t.environment }])
    ) as Record<ProvingTrialId, TrialEnvironment>
  );

  const [history, setHistory] = useState<Record<string, Part>[]>([]);

  const parts = buildsByTrial[trialId];
  const trial = useMemo(() => getProvingTrial(trialId), [trialId]);
  const environment = envByTrial[trialId];
  const diagnostics = useMemo(
    () => analyzeContraption(parts, environment),
    [parts, environment]
  );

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
  }, [trialId, phase]);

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
  }, [trialId, phase]);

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
  }, [trialId, phase]);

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
  }, [trialId, phase]);

  const handleClearToCore = useCallback(() => {
    playEraseSound();
    setBuildsByTrial((prev) => {
      setHistory((h) => [...h.slice(-24), prev[trialId]]);
      return { ...prev, [trialId]: createBlankCoreParts() };
    });
  }, [trialId]);

  const setCurrentParts = useCallback(
    (next: Record<string, Part>, pushHistory = true) => {
      setBuildsByTrial((prev) => {
        if (pushHistory) {
          setHistory((h) => [...h.slice(-24), prev[trialId]]);
        }
        return { ...prev, [trialId]: next };
      });
    },
    [trialId]
  );

  const handleSelectTrial = useCallback((nextId: ProvingTrialId) => {
    setTrialId(nextId);
    setPhase("build");
    setSimSnap(null);
    setHistory([]);
    pilotControlsRef.current = { boost: false, steer: 0, pitch: 0 };
    setBoostActive(false);
  }, []);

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
      setCurrentParts(next);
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
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1]!;
      playUndoSound();
      setBuildsByTrial((b) => ({ ...b, [trialId]: last }));
      return prev.slice(0, -1);
    });
  }, [trialId]);

  const handleReset = useCallback(() => {
    playUndoSound();
    setCurrentParts(createTrialStarterParts(trialId));
  }, [trialId, setCurrentParts]);

  const handleLaunch = useCallback(() => {
    playLaunchSound();
    setStageMenuOpen(false);
    setSimSnap(null);
    setRunNonce((n) => n + 1);
    setPhase("run");
  }, []);

  const handleEditBuild = useCallback(() => {
    pilotControlsRef.current = { boost: false, steer: 0, pitch: 0 };
    setBoostActive(false);
    setPhase("build");
    setSimSnap(null);
  }, []);

  const handleSimSnapshot = useCallback(
    (snap: ProvingSimSnapshot) => {
      setSimSnap(snap);
      if (snap.status === "won") {
        setWonTrials((prev) =>
          prev[snap.trialId] ? prev : { ...prev, [snap.trialId]: true }
        );
      }
    },
    []
  );

  const handleNextTrial = useCallback(() => {
    const idx = PROVING_TRIALS.findIndex((t) => t.id === trialId);
    const next = PROVING_TRIALS[(idx + 1) % PROVING_TRIALS.length]!;
    handleSelectTrial(next.id);
  }, [trialId, handleSelectTrial]);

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
        await signInApp({ callbackUrl: "/lite?handoff=studio" });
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

  // Keyboard shortcuts: WASD / Arrows = 3D Pilot, Space = Boost/Launch, Tab = Focus Pad / Scout Course, Esc = Edit Build
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        e.preventDefault();
        if (phase === "run") {
          pilotControlsRef.current.boost = true;
          setBoostActive(true);
        } else {
          handleLaunch();
        }
      } else if (e.code === "Tab" && phase === "build") {
        e.preventDefault();
        setCameraView((v) => (v === "pad" ? "scout" : "pad"));
      } else if (e.code === "Escape" && phase === "run") {
        handleEditBuild();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && phase === "build") {
        e.preventDefault();
        handleUndo();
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
  }, [phase, handleLaunch, handleEditBuild, handleUndo]);

  return (
    <div className="relative h-[100dvh] w-screen overflow-hidden bg-slate-100 text-slate-900">
      {/* Full-Bleed 3D Canvas */}
      <LiteCanvas
        trialId={trialId}
        environment={environment}
        phase={phase}
        cameraView={cameraView}
        parts={parts}
        diagnostics={diagnostics}
        activePartKind={activePartKind}
        removeMode={removeMode}
        mirrorX={mirrorX}
        runNonce={runNonce}
        pilotControlsRef={pilotControlsRef}
        onSnapSocket={handleSnapSocket}
        onRemovePart={handleRemovePart}
        onSimSnapshot={handleSimSnapshot}
      />

      {/* Top Floating Bar */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-col items-center gap-2 p-3 sm:p-4">
        <div className="pointer-events-auto flex w-full max-w-3xl items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white/90 px-2.5 py-2 shadow-lg backdrop-blur-md">
          <div className="flex items-center gap-1.5">
            <Link
              href="/"
              className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              title="Back to Home"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div className="hidden pr-1 sm:block">
              <div className="text-xs font-bold tracking-tight text-slate-900">
                Stage Runner
              </div>
              <div className="text-[10px] text-slate-500">
                {phase === "build"
                  ? cameraView === "scout"
                    ? "Scouting Course"
                    : "Building on Pad"
                  : "Live Physics"}
              </div>
            </div>
          </div>

          {/* Center: Compact Stage Picker Pill (Build) or Live Stage Readout (Run) */}
          <div className="relative flex flex-1 items-center justify-center">
            {phase === "build" ? (
              <button
                type="button"
                onClick={() => setStageMenuOpen((open) => !open)}
                aria-expanded={stageMenuOpen}
                className="flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-slate-50/90 px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-100"
                title="Choose target Stage & preview conditions"
              >
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Stage
                </span>
                {wonTrials[trial.id] && (
                  <Trophy className="h-3.5 w-3.5 text-amber-500" />
                )}
                <span className="font-bold text-slate-900">{trial.name}</span>
                {Math.hypot(...environment.wind) > 0.5 && (
                  <span className="hidden items-center gap-0.5 rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 sm:inline-flex">
                    <Wind className="h-2.5 w-2.5" />
                    Wind
                  </span>
                )}
                <ChevronDown
                  className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                    stageMenuOpen ? "rotate-180" : ""
                  }`}
                />
              </button>
            ) : (
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <span className="rounded-lg bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white">
                  {trial.name}
                </span>
                <span className="font-mono font-bold text-slate-900">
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
          <div className="flex items-center gap-1">
            {phase === "build" && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setCameraView((v) => (v === "pad" ? "scout" : "pad"))
                  }
                  className={`flex h-9 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold transition ${
                    cameraView === "scout"
                      ? "bg-indigo-100 text-indigo-700 ring-1 ring-indigo-300"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                  title="Toggle Focus Pad / Scout Course (Tab)"
                >
                  <Compass className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">
                    {cameraView === "scout" ? "Focus Pad" : "Scout"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setMirrorX((m) => !m)}
                  className={`flex h-9 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold transition ${
                    mirrorX
                      ? "bg-sky-100 text-sky-700 ring-1 ring-sky-300"
                      : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                  }`}
                  title="Mirror Left/Right"
                >
                  <FlipHorizontal2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Mirror</span>
                </button>
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={history.length === 0}
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-600 transition hover:bg-slate-200 disabled:opacity-35"
                  title="Undo"
                >
                  <Undo2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={handleClearToCore}
                  className="flex h-9 items-center gap-1 rounded-xl bg-slate-100 px-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-200"
                  title="Clear to Core only"
                >
                  <Eraser className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">Clear</span>
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  className="flex h-9 items-center gap-1 rounded-xl bg-slate-100 px-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-200"
                  title="Reset to Starter Contraption"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Reset</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleOpenInStudio()}
                  disabled={openingStudio}
                  className="flex h-9 items-center gap-1 rounded-xl bg-slate-900 px-2.5 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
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
          <div className="pointer-events-auto flex w-full max-w-xl flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white/95 p-3.5 shadow-2xl backdrop-blur-xl">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Select 3D Stage
              </span>
              <span className="text-[11px] font-medium text-slate-500">
                Press <kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px]">Tab</kbd> to Scout Course
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {PROVING_TRIALS.map((t) => {
                const active = t.id === trialId;
                const won = Boolean(wonTrials[t.id]);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      handleSelectTrial(t.id);
                      setStageMenuOpen(false);
                    }}
                    className={`flex items-center justify-center gap-1 rounded-xl px-2.5 py-2 text-xs font-semibold transition ${
                      active
                        ? "bg-slate-900 text-white shadow-sm"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    {won && <Trophy className="h-3 w-3 text-amber-400" />}
                    <span className="truncate">{t.name}</span>
                  </button>
                );
              })}
            </div>

            <div className="text-xs text-slate-600">{trial.goalText}</div>

            <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5 text-[11px] font-semibold">
              <span className="mr-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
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
          </div>
        )}

        {/* Calm 1-Line Readout (Build) or Live Stage Condition Dials (Run) */}
        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5">
          {phase === "build" ? (
            <div className="flex flex-wrap items-center justify-center gap-2 rounded-full border border-slate-200/80 bg-white/85 px-3.5 py-1 text-xs shadow-sm backdrop-blur-md">
              <span className="font-medium text-slate-500">
                {diagnostics.partCount}/{LITE_MAX_PARTS} · {diagnostics.totalMass}kg
                {diagnostics.liftThrustCount > 0 && (
                  <> · Lift {diagnostics.liftTwr}×</>
                )}
              </span>
              <span className="text-slate-300">•</span>
              <span
                className={`font-medium ${
                  diagnostics.stability < 0.55
                    ? "text-rose-600"
                    : "text-emerald-600"
                }`}
              >
                {diagnostics.tip}
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-center gap-1 rounded-full border border-slate-200/80 bg-white/88 px-2.5 py-1 text-[11px] font-semibold shadow-sm backdrop-blur-md">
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
      </div>

      {/* Win / Fail Result Overlay Card */}
      {phase === "run" && simSnap && simSnap.status !== "running" && (
        <div className="pointer-events-none fixed inset-x-0 top-28 z-30 flex justify-center px-4">
          <div
            className={`pointer-events-auto flex w-full max-w-md flex-col items-center gap-3 rounded-3xl border p-5 text-center shadow-2xl backdrop-blur-md ${
              simSnap.status === "won"
                ? "border-emerald-300 bg-emerald-50/95 text-emerald-950"
                : "border-rose-300 bg-rose-50/95 text-rose-950"
            }`}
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
            <div className="flex w-full items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleEditBuild}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-slate-800"
              >
                <Wrench className="h-4 w-4" />
                <span>Tweak Build</span>
              </button>
              <button
                type="button"
                onClick={handleNextTrial}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-500"
              >
                <span>Next Trial</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Floating Dock */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center gap-1.5 p-3 pb-5 sm:p-4">
        {phase === "build" && (
          <div className="pointer-events-none text-[11px] font-medium text-slate-600 drop-shadow-sm">
            {removeMode
              ? "Tap any part to pop it off • Drag sky to orbit"
              : `${LITE_PART_SPECS[activePartKind].shortHint} • Tap blue dots to snap`}
          </div>
        )}

        <div className="pointer-events-auto flex w-full max-w-2xl items-center justify-between gap-2 rounded-3xl border border-slate-200/90 bg-white/90 p-2 shadow-xl backdrop-blur-md">
          {phase === "build" ? (
            <>
              {/* 5 Chunky Part Pills + Remove */}
              <div className="flex flex-1 items-center gap-1.5 overflow-x-auto">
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
                      className={`flex min-w-[58px] flex-1 flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2 text-[11px] font-bold transition ${
                        selected
                          ? "bg-slate-900 text-white shadow-md"
                          : "bg-slate-100/90 text-slate-700 hover:bg-slate-200/80"
                      }`}
                    >
                      <span
                        className="flex h-6 w-6 items-center justify-center rounded-full"
                        style={{
                          backgroundColor: selected ? spec.color : `${spec.color}22`,
                          color: selected ? "#FFFFFF" : spec.color,
                        }}
                      >
                        {PART_ICONS[kind]}
                      </span>
                      <span>{spec.label}</span>
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => setRemoveMode((r) => !r)}
                  className={`flex min-w-[54px] flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2 text-[11px] font-bold transition ${
                    removeMode
                      ? "bg-rose-600 text-white shadow-md"
                      : "bg-slate-100/90 text-slate-600 hover:bg-rose-50 hover:text-rose-600"
                  }`}
                >
                  <span className="flex h-6 w-6 items-center justify-center">
                    <Trash2 className="h-4 w-4" />
                  </span>
                  <span>Pop</span>
                </button>
              </div>

              {/* Big Emerald GO Button */}
              <button
                type="button"
                onClick={handleLaunch}
                className="flex h-14 shrink-0 items-center gap-2 rounded-2xl bg-emerald-500 px-5 text-base font-extrabold text-white shadow-lg shadow-emerald-500/30 transition hover:bg-emerald-400 active:scale-95"
              >
                <Play className="h-5 w-5 fill-current" />
                <span>GO!</span>
              </button>
            </>
          ) : (
            <div className="flex w-full items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleEditBuild}
                className="flex h-13 items-center justify-center gap-1.5 rounded-2xl bg-slate-900 px-3.5 py-3 text-xs font-bold text-white transition hover:bg-slate-800 active:scale-95 sm:text-sm"
              >
                <Wrench className="h-4 w-4" />
                <span>Edit</span>
              </button>

              {/* Touch / Mouse 3D Pilot Steer Controls */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Steer left"
                  onPointerDown={() => {
                    pilotControlsRef.current.steer = -1;
                  }}
                  onPointerUp={() => {
                    pilotControlsRef.current.steer = 0;
                  }}
                  onPointerLeave={() => {
                    pilotControlsRef.current.steer = 0;
                  }}
                  className="flex h-13 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-800 transition hover:bg-slate-200 active:bg-slate-300"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  aria-label="Steer right"
                  onPointerDown={() => {
                    pilotControlsRef.current.steer = 1;
                  }}
                  onPointerUp={() => {
                    pilotControlsRef.current.steer = 0;
                  }}
                  onPointerLeave={() => {
                    pilotControlsRef.current.steer = 0;
                  }}
                  className="flex h-13 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-800 transition hover:bg-slate-200 active:bg-slate-300"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </div>

              {diagnostics.thrusterCount > 0 && (
                <button
                  type="button"
                  onPointerDown={() => {
                    pilotControlsRef.current.boost = true;
                    setBoostActive(true);
                  }}
                  onPointerUp={() => {
                    pilotControlsRef.current.boost = false;
                    setBoostActive(false);
                  }}
                  onPointerLeave={() => {
                    pilotControlsRef.current.boost = false;
                    setBoostActive(false);
                  }}
                  className={`flex h-13 flex-1 items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-extrabold text-white shadow-lg transition active:scale-95 ${
                    boostActive
                      ? "bg-amber-500 shadow-amber-500/40"
                      : "bg-orange-500 shadow-orange-500/30 hover:bg-orange-400"
                  }`}
                >
                  <Flame className="h-5 w-5 fill-current" />
                  <span>BOOST</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleLaunch}
                className="flex h-13 items-center justify-center gap-1.5 rounded-2xl bg-slate-100 px-3.5 py-3 text-xs font-bold text-slate-700 transition hover:bg-slate-200 active:scale-95 sm:text-sm"
                title="Re-run Physics"
              >
                <RotateCcw className="h-4 w-4" />
                <span className="hidden sm:inline">Retry</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
