import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Flame,
  GitFork,
  Loader2,
  Pencil,
  Play,
  Rocket,
  RotateCcw,
  Sparkles,
  Square,
  Swords,
  X,
  Zap,
} from "lucide-react";
import { type Model } from "database";
import {
  analyzeShip,
  CONTRAPTION_ARENA_MODE_ID,
  decodeSceneState,
  generateRoomCode,
  getVisibleParts,
} from "@blocks/core";
import { CubesRenderer } from "@/components/editor/Cubes";
import { getPartGeometry } from "@/components/editor/parts/geometries";
import PlaySimulation from "@/components/editor/PlaySimulation";
import { getEnvironmentPreset } from "@/components/editor/environments";
import {
  RocketCanvas,
  type FlightHudSnapshot,
} from "@/components/shipyard/ShipyardCanvas";
import {
  EMPTY_FLIGHT_INPUT,
  type FlightInput,
} from "@/simulation/shipFlight";
import { api } from "@/utils/api";
import { signInApp } from "@/lib/auth-client";
import { SIZE } from "@/lib/utils";

export const PENDING_ARENA_SHIP_KEY = "blocks:pendingArenaShip";

export type PostcardModel = Model & {
  author?: { id: string; name: string | null; image: string | null } | null;
};

type PostcardMode = "inspect" | "physics" | "flight";

const INITIAL_FLIGHT_HUD: FlightHudSnapshot = {
  status: "flying",
  distance: 0,
  score: 0,
  asteroidsDestroyed: 0,
  coreHp: 4,
  maxCoreHp: 4,
  partsAlive: 1,
  partsLost: 0,
  speed: 0,
  thrustImbalance: 0,
  hasBlasters: false,
};

export default function PlayablePostcard({
  model,
  embedded = false,
}: {
  model: PostcardModel;
  embedded?: boolean;
}) {
  const router = useRouter();
  const { data: session } = useSession();

  const [mode, setMode] = useState<PostcardMode>("inspect");
  const [resetSeq, setResetSeq] = useState(0);
  const [dropBallSeq, setDropBallSeq] = useState(0);
  const [blastCount, setBlastCount] = useState(0);
  const [copied, setCopied] = useState(false);
  const [showEmbedModal, setShowEmbedModal] = useState(false);
  const [embedCopied, setEmbedCopied] = useState(false);
  const [flightHud, setFlightHud] =
    useState<FlightHudSnapshot>(INITIAL_FLIGHT_HUD);
  const flightInputRef = useRef<FlightInput>({ ...EMPTY_FLIGHT_INPUT });

  const { state, parts, assemblies, shipDiag, breakdown } = useMemo(() => {
    const decoded = decodeSceneState(model.data);
    const diag = analyzeShip(decoded.parts);
    const vis = getVisibleParts(decoded);

    const interestingKinds: Record<string, string> = {
      thruster: "Thruster",
      blaster: "Blaster",
      wing: "Wing",
      gyro: "Gyro",
      shield: "Shield",
      wheel: "Wheel",
      switch: "Switch",
      launcher: "Launcher",
      spawner: "Spawner",
      bumper: "Bumper",
      explosive: "Explosive",
    };
    const counts = new Map<string, number>();
    for (const p of vis) {
      const label = interestingKinds[p.kind];
      if (label) {
        counts.set(label, (counts.get(label) ?? 0) + 1);
      }
    }
    const wireCount = Object.keys(decoded.wires ?? {}).length;
    const pills: string[] = [];
    for (const [label, count] of counts.entries()) {
      pills.push(`${count} ${label}${count > 1 ? "s" : ""}`);
    }
    if (wireCount > 0) {
      pills.push(`${wireCount} Wire${wireCount > 1 ? "s" : ""}`);
    }

    return {
      state: decoded,
      parts: vis,
      assemblies: Object.values(decoded.assemblies),
      shipDiag: diag,
      breakdown: pills.slice(0, 4),
    };
  }, [model.data]);

  const env = getEnvironmentPreset(state.environmentId);
  const cameraPosition: [number, number, number] = state.heroCamera
    ? state.heroCamera.position
    : [SIZE * 1.9, SIZE * 1.4, SIZE * 1.9];
  const cameraTarget: [number, number, number] = state.heroCamera
    ? state.heroCamera.target
    : [0, 1, 0];

  const embedSnippet = useMemo(() => {
    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : "https://block-art.vercel.app";
    return `<iframe src="${origin}/embed/${model.id}" width="100%" height="480" style="border:0;border-radius:16px;overflow:hidden" allow="fullscreen" loading="lazy"></iframe>`;
  }, [model.id]);

  const handleCopyEmbed = useCallback(() => {
    if (typeof window === "undefined") return;
    void navigator.clipboard?.writeText(embedSnippet);
    setEmbedCopied(true);
    setTimeout(() => setEmbedCopied(false), 2000);
  }, [embedSnippet]);

  const isShip = shipDiag.hasCore;
  const isOwner = Boolean(session?.user?.id && session.user.id === model.authorId);

  const forkMutation = api.model.fork.useMutation({
    onSuccess: (remixed) => {
      void router.push(`/m/${remixed.id}/edit`);
    },
  });

  // Keyboard flight controls when in Test Fly mode
  useEffect(() => {
    if (mode !== "flight") return;
    const keys = { left: false, right: false };
    const syncSteer = () => {
      flightInputRef.current.steer = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    };
    const onKey = (e: KeyboardEvent, down: boolean) => {
      const k = e.key.toLowerCase();
      if (k === "w" || k === "arrowup") flightInputRef.current.boost = down ? 1 : 0;
      if (k === "a" || k === "arrowleft") {
        keys.left = down;
        syncSteer();
      }
      if (k === "d" || k === "arrowright") {
        keys.right = down;
        syncSteer();
      }
      if (k === " ") {
        if (down) e.preventDefault();
        flightInputRef.current.fire = down;
      }
    };
    const handleDown = (e: KeyboardEvent) => onKey(e, true);
    const handleUp = (e: KeyboardEvent) => onKey(e, false);
    window.addEventListener("keydown", handleDown);
    window.addEventListener("keyup", handleUp);
    return () => {
      window.removeEventListener("keydown", handleDown);
      window.removeEventListener("keyup", handleUp);
      flightInputRef.current = { ...EMPTY_FLIGHT_INPUT };
    };
  }, [mode]);

  const handleCopyLink = useCallback(() => {
    if (typeof window === "undefined") return;
    void navigator.clipboard?.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, []);

  const handleRemix = useCallback(() => {
    if (!session?.user) {
      void signInApp({ callbackUrl: `/m/${model.id}` });
      return;
    }
    forkMutation.mutate({ id: model.id });
  }, [session?.user, model.id, forkMutation]);

  const handleLaunchBattle = useCallback(() => {
    try {
      sessionStorage.setItem(
        PENDING_ARENA_SHIP_KEY,
        JSON.stringify({ name: model.name, parts: state.parts })
      );
    } catch {
      // Ignore storage quota errors
    }
    const code = generateRoomCode();
    void router.push(`/play/${code}?mode=${CONTRAPTION_ARENA_MODE_ID}`);
  }, [model.name, state.parts, router]);

  return (
    <div
      data-touch-chrome=""
      className={`relative w-full overflow-hidden text-white ${
        embedded ? "h-screen" : "flex-1"
      }`}
      style={{ backgroundColor: env.background }}
    >
      {/* 3D Canvas Stage */}
      {mode === "flight" && isShip ? (
        <RocketCanvas
          parts={state.parts}
          attachment="ports"
          getGeometry={getPartGeometry}
          flightRunId={1}
          touchInputRef={flightInputRef}
          onFlightHudUpdate={setFlightHud}
        />
      ) : (
        <Canvas
          shadows
          dpr={[1, 2]}
          camera={{ fov: 45, position: cameraPosition }}
        >
          <color attach="background" args={[env.background]} />
          <fog attach="fog" args={[env.fogColor, env.fogNear, env.fogFar]} />
          <hemisphereLight
            args={[env.hemiSky, env.hemiGround, env.hemiIntensity]}
          />
          <directionalLight
            castShadow
            color={env.keyColor}
            intensity={env.keyIntensity}
            position={env.keyPosition}
          />
          <directionalLight
            color={env.rimColor}
            intensity={env.rimIntensity}
            position={[-22, 18, -24]}
          />
          <gridHelper
            args={[48, 48, env.gridSectionColor, env.gridCellColor]}
            position={[0, -0.5, 0]}
          />

          {mode === "physics" ? (
            <PlaySimulation
              sceneState={state}
              resetSeq={resetSeq}
              dropBallSeq={dropBallSeq}
              blastOnClick={true}
              onBlast={() => setBlastCount((c) => c + 1)}
            />
          ) : (
            <>
              <CubesRenderer data={parts} />
              {assemblies.map((assembly) => (
                <group
                  key={assembly.id}
                  position={assembly.transform.position}
                  quaternion={assembly.transform.quaternion}
                  scale={assembly.transform.scale}
                >
                  <CubesRenderer
                    data={Object.entries(assembly.parts).map(([id, part]) => ({
                      id,
                      ...part,
                    }))}
                  />
                </group>
              ))}
            </>
          )}

          <OrbitControls
            makeDefault
            minPolarAngle={0}
            maxPolarAngle={Math.PI / 2.05}
            target={cameraTarget}
            autoRotate={mode === "inspect"}
            autoRotateSpeed={1.6}
            enableZoom={true}
            enablePan={true}
          />
        </Canvas>
      )}

      {/* Top Floating Postcard Header (hidden in chromeless /embed/[id]) */}
      {!embedded && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-wrap items-start justify-between gap-3 p-4 sm:p-6">
          <div className="pointer-events-auto rounded-2xl border border-white/15 bg-slate-900/80 px-4 py-3 text-white shadow-xl backdrop-blur-md">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/20 px-2.5 py-0.5 text-[11px] font-bold text-sky-300">
                {isShip ? (
                  <>
                    <Rocket className="h-3 w-3" /> Playable Ship
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3 w-3" /> Playable 3D Postcard
                  </>
                )}
              </span>
              <span className="text-xs text-slate-300">
                {parts.length} {parts.length === 1 ? "part" : "parts"}
              </span>
            </div>
            <h1 className="mt-1 text-xl font-black tracking-tight text-white">
              {model.name}
            </h1>
            {model.author?.name && (
              <p className="text-xs text-slate-400">by {model.author.name}</p>
            )}
            {breakdown.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {breakdown.map((pill) => (
                  <span
                    key={pill}
                    className="rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-slate-200"
                  >
                    {pill}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Share, Embed & Remix Actions */}
          <div className="pointer-events-auto flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-900/80 px-3.5 py-2 text-xs font-bold text-white backdrop-blur-md transition hover:bg-slate-800"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Link Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Share Link</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowEmbedModal((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-900/80 px-3.5 py-2 text-xs font-bold text-white backdrop-blur-md transition hover:bg-slate-800"
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>Embed</span>
            </button>

            <button
              type="button"
              onClick={handleRemix}
              disabled={forkMutation.isLoading}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-black text-slate-950 shadow-lg transition hover:bg-slate-200 disabled:opacity-60"
            >
              {forkMutation.isLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <GitFork className="h-3.5 w-3.5" />
              )}
              <span>Remix in Studio</span>
            </button>

            {isOwner && (
              <Link
                href={`/m/${model.id}/edit`}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/40 bg-sky-500/20 px-3.5 py-2 text-xs font-bold text-sky-200 backdrop-blur-md transition hover:bg-sky-500/30"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>Edit</span>
              </Link>
            )}
          </div>
        </div>
      )}

      {/* Embed Code Popover */}
      {!embedded && showEmbedModal && (
        <div className="pointer-events-auto absolute right-4 top-20 z-20 w-full max-w-md rounded-2xl border border-white/15 bg-slate-900/95 p-4 text-white shadow-2xl backdrop-blur-md sm:right-6">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black uppercase tracking-wider text-sky-300">
              Embed this model
            </span>
            <button
              type="button"
              aria-label="Close embed panel"
              onClick={() => setShowEmbedModal(false)}
              className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Copy the code to embed this model on another page.
          </p>
          <pre className="mt-2.5 overflow-x-auto rounded-xl border border-white/10 bg-slate-950 p-3 font-mono text-[11px] text-sky-200">
            {embedSnippet}
          </pre>
          <div className="mt-3 flex items-center justify-between gap-2">
            <Link
              href={`/embed/${model.id}`}
              target="_blank"
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-300 hover:text-white"
            >
              Preview <ExternalLink className="h-3 w-3" />
            </Link>
            <button
              type="button"
              onClick={handleCopyEmbed}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-1.5 text-xs font-black text-slate-950 transition hover:bg-sky-400"
            >
              {embedCopied ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy Iframe</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Chromeless Embed Badge ("Built in Blocks · Remix") */}
      {embedded && (
        <a
          href={`/m/${model.id}`}
          target="_blank"
          rel="noreferrer"
          className="pointer-events-auto absolute right-3 top-3 z-20 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-slate-900/80 px-3 py-1.5 text-[11px] font-bold text-white shadow-lg backdrop-blur-md transition hover:bg-slate-800"
        >
          <Sparkles className="h-3 w-3 text-sky-400" />
          <span>Built in Blocks · Remix</span>
          <ExternalLink className="h-3 w-3 text-slate-400" />
        </a>
      )}

      {/* Flight HUD overlay when Test Flying */}
      {mode === "flight" && (
        <div className="pointer-events-none absolute left-4 top-28 z-10 rounded-xl border border-white/10 bg-slate-900/80 px-3.5 py-2.5 text-xs backdrop-blur-md">
          <div className="font-bold text-sky-300">
            Score {flightHud.score} · {Math.round(flightHud.distance)}m
          </div>
          <div className="mt-1 text-[11px] text-slate-300">
            WASD / Arrows to fly · Space to fire
          </div>
        </div>
      )}

      {/* Physics Sandbox Hint */}
      {mode === "physics" && (
        <div className="pointer-events-none absolute left-1/2 top-24 z-10 -translate-x-1/2 rounded-full border border-amber-400/30 bg-slate-900/85 px-4 py-1.5 text-xs font-semibold text-amber-200 backdrop-blur-md">
          Click any block to blast it · Blasts: {blastCount}
        </div>
      )}

      {/* Bottom Interactive Toybox Bar */}
      <div className="pointer-events-none absolute inset-x-0 bottom-5 z-10 flex justify-center px-4">
        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-white/15 bg-slate-900/85 p-2 shadow-2xl backdrop-blur-md">
          {mode === "physics" ? (
            <>
              <button
                type="button"
                onClick={() => setDropBallSeq((s) => s + 1)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-black text-slate-950 transition hover:bg-amber-400 active:scale-95"
              >
                <Flame className="h-3.5 w-3.5" />
                <span>Drop Cannonball</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setResetSeq((s) => s + 1);
                  setBlastCount(0);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-800 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-slate-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset</span>
              </button>
              <button
                type="button"
                onClick={() => setMode("inspect")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-rose-600"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>Stop</span>
              </button>
            </>
          ) : mode === "flight" ? (
            <button
              type="button"
              onClick={() => setMode("inspect")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-4 py-2 text-xs font-bold text-white transition hover:bg-rose-600"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              <span>Exit Flight</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setBlastCount(0);
                  setMode("physics");
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-slate-950 transition hover:bg-emerald-400 active:scale-95"
              >
                <Zap className="h-3.5 w-3.5 fill-current" />
                <span>Play Physics</span>
              </button>

              <Link
                href={`/m/${encodeURIComponent(model.id)}/vs/preset-wedge-rammer`}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/20 px-4 py-2 text-xs font-bold text-amber-200 transition hover:bg-amber-500/30 active:scale-95"
              >
                <Swords className="h-3.5 w-3.5" />
                <span>Duel in Gauntlet</span>
              </Link>

              {isShip && (
                <>
                  <button
                    type="button"
                    onClick={() => setMode("flight")}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-black text-slate-950 transition hover:bg-sky-400 active:scale-95"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>Test Fly</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleLaunchBattle}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/20 px-4 py-2 text-xs font-bold text-amber-200 transition hover:bg-amber-500/30 active:scale-95"
                  >
                    <Swords className="h-3.5 w-3.5" />
                    <span>Battle in Arena</span>
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
