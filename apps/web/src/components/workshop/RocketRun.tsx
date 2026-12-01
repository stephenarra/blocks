import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@ui-sdk/react/button";
import { Flame, Heart, Rocket, Wrench, Zap } from "lucide-react";
import { analyzeShip, type AssemblyAttachment, type Part } from "@blocks/core";
import { getPartGeometry } from "@/components/editor/parts/geometries";
import {
  RocketCanvas,
  type FlightHudSnapshot,
  type RocketCanvasProps,
} from "@/components/shipyard/ShipyardCanvas";
import { playLaunchSound } from "@/lib/sound";
import { EMPTY_FLIGHT_INPUT, type FlightInput } from "@/simulation/shipFlight";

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

export function RocketRun({
  parts,
  attachment,
  getGeometry = getPartGeometry,
  onExit,
}: {
  parts: Record<string, Part>;
  attachment: AssemblyAttachment;
  getGeometry?: RocketCanvasProps["getGeometry"];
  onExit: () => void;
}) {
  const touchInputRef = useRef<FlightInput>({ ...EMPTY_FLIGHT_INPUT });
  const [flightRunId, setFlightRunId] = useState(1);
  const diagnostics = useMemo(
    () => analyzeShip(parts, attachment),
    [parts, attachment]
  );
  const initialHud = useMemo(
    () => ({
      ...INITIAL_FLIGHT_HUD,
      partsAlive: diagnostics.attachedIds.length,
      hasBlasters: diagnostics.totalFirepower > 0,
    }),
    [diagnostics]
  );
  const [flightHud, setFlightHud] = useState(initialHud);

  const handleLaunch = useCallback(() => {
    touchInputRef.current = { ...EMPTY_FLIGHT_INPUT };
    setFlightHud(initialHud);
    setFlightRunId((current) => current + 1);
    playLaunchSound();
  }, [initialHud]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === "Escape") onExit();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onExit]);

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-slate-950 text-slate-100">
      <RocketCanvas
        key={flightRunId}
        parts={parts}
        attachment={attachment}
        getGeometry={getGeometry}
        flightRunId={flightRunId}
        touchInputRef={touchInputRef}
        onFlightHudUpdate={setFlightHud}
      />
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 grid grid-cols-[1fr_auto] items-center gap-2 p-3 sm:flex sm:justify-between sm:p-4">
        <span className="bg-slate-950/85 justify-self-start rounded-xl px-3 py-2 text-sm font-bold">
          Rocket Run
        </span>
        <div className="bg-slate-950/85 pointer-events-auto order-last col-span-2 flex w-fit items-center gap-2 rounded-2xl border border-slate-700/80 px-3 py-2 backdrop-blur-md sm:order-none sm:gap-4 sm:px-4">
          <div className="text-center">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Distance
            </div>
            <div className="font-mono text-base font-bold text-sky-300">
              {flightHud.distance}m
            </div>
          </div>
          <div className="h-6 w-px bg-slate-800" />
          <div className="text-center">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Score
            </div>
            <div className="font-mono text-base font-bold text-amber-300">
              {flightHud.score}
            </div>
          </div>
          <div className="h-6 w-px bg-slate-800" />
          <div className="flex items-center gap-1.5">
            <Heart className="h-4 w-4 text-rose-400" />
            <div className="flex gap-1">
              {Array.from({ length: flightHud.maxCoreHp }).map((_, i) => (
                <span
                  key={i}
                  className={`h-2.5 w-3.5 rounded-sm transition ${
                    i < flightHud.coreHp ? "bg-rose-500" : "bg-slate-800"
                  }`}
                />
              ))}
            </div>
          </div>
          <div className="hidden h-6 w-px bg-slate-800 sm:block" />
          <div className="hidden text-center sm:block">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Modules
            </div>
            <div className="font-mono text-sm font-bold text-emerald-300">
              {flightHud.partsAlive}
              {flightHud.partsLost > 0 && (
                <span className="ml-1 text-rose-400">
                  (-{flightHud.partsLost})
                </span>
              )}
            </div>
          </div>
        </div>
        {flightHud.status === "flying" && (
          <Button
            onClick={onExit}
            className="pointer-events-auto flex h-10 items-center gap-2 rounded-xl border border-sky-400/60 bg-slate-900/90 px-3 text-sm font-bold text-sky-200 hover:bg-slate-800"
          >
            <Wrench className="size-4" aria-hidden="true" />
            Tweak Build
          </Button>
        )}
      </div>
      {flightHud.status === "flying" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-end justify-between p-4 sm:p-6">
          <div className="pointer-events-auto flex items-center gap-2 sm:hidden">
            <button
              type="button"
              aria-label="Steer left"
              onPointerDown={() => {
                touchInputRef.current.steer = -1;
              }}
              onPointerUp={() => {
                touchInputRef.current.steer = 0;
              }}
              onPointerCancel={() => {
                touchInputRef.current.steer = 0;
              }}
              onPointerLeave={() => {
                touchInputRef.current.steer = 0;
              }}
              className="flex h-14 w-14 touch-none items-center justify-center rounded-2xl border border-slate-700 bg-slate-900/80 text-xl font-bold text-white active:bg-sky-500/40"
            >
              ◀
            </button>
            <button
              type="button"
              aria-label="Steer right"
              onPointerDown={() => {
                touchInputRef.current.steer = 1;
              }}
              onPointerUp={() => {
                touchInputRef.current.steer = 0;
              }}
              onPointerCancel={() => {
                touchInputRef.current.steer = 0;
              }}
              onPointerLeave={() => {
                touchInputRef.current.steer = 0;
              }}
              className="flex h-14 w-14 touch-none items-center justify-center rounded-2xl border border-slate-700 bg-slate-900/80 text-xl font-bold text-white active:bg-sky-500/40"
            >
              ▶
            </button>
          </div>

          <div className="mx-auto hidden rounded-full border border-slate-800/80 bg-slate-950/75 px-4 py-1.5 text-xs text-slate-300 backdrop-blur-md sm:flex sm:items-center sm:gap-3">
            <span>
              <strong className="text-white">A / D</strong> Steer
            </span>
            <span className="text-slate-600">·</span>
            <span>
              <strong className="text-white">W</strong> Boost
            </span>
            {flightHud.hasBlasters && (
              <span>
                <strong className="text-white">Space</strong> Fire Blasters
              </span>
            )}
            <span className="text-slate-600">·</span>
            <span>
              <strong className="text-white">Esc</strong> Tweak Build
            </span>
          </div>

          <div className="pointer-events-auto flex items-center gap-2 sm:hidden">
            <button
              type="button"
              onPointerDown={() => {
                touchInputRef.current.boost = 1;
              }}
              onPointerUp={() => {
                touchInputRef.current.boost = 0;
              }}
              onPointerCancel={() => {
                touchInputRef.current.boost = 0;
              }}
              onPointerLeave={() => {
                touchInputRef.current.boost = 0;
              }}
              className="flex h-14 w-14 touch-none flex-col items-center justify-center rounded-2xl border border-sky-400/60 bg-sky-500/30 text-xs font-bold text-sky-100 active:bg-sky-500/60"
            >
              <Flame className="h-5 w-5" />
              BOOST
            </button>
            {flightHud.hasBlasters && (
              <button
                type="button"
                onPointerDown={() => {
                  touchInputRef.current.fire = true;
                }}
                onPointerUp={() => {
                  touchInputRef.current.fire = false;
                }}
                onPointerCancel={() => {
                  touchInputRef.current.fire = false;
                }}
                onPointerLeave={() => {
                  touchInputRef.current.fire = false;
                }}
                className="flex h-14 w-14 touch-none flex-col items-center justify-center rounded-2xl border border-amber-400/60 bg-amber-500/30 text-xs font-bold text-amber-100 active:bg-amber-500/60"
              >
                <Zap className="h-5 w-5" />
                FIRE
              </button>
            )}
          </div>
        </div>
      )}

      {flightHud.status === "destroyed" && (
        <div className="bg-slate-950/65 absolute inset-0 z-30 flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl border border-slate-700/90 bg-slate-900/95 p-6 text-center shadow-2xl">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/20 text-rose-400">
              <Rocket className="h-6 w-6" />
            </div>
            <h2 className="text-xl font-bold text-white">Hull breached</h2>
            <p className="mt-1 text-xs text-slate-400">
              Protect the core and steer around asteroids.
            </p>

            <div className="mt-5 grid grid-cols-3 gap-2 rounded-2xl bg-slate-950/80 p-3">
              <div>
                <div className="text-[10px] uppercase text-slate-400">
                  Distance
                </div>
                <div className="font-mono text-lg font-bold text-sky-300">
                  {flightHud.distance}m
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-slate-400">
                  Blasted
                </div>
                <div className="font-mono text-lg font-bold text-amber-300">
                  {flightHud.asteroidsDestroyed}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-slate-400">
                  Score
                </div>
                <div className="font-mono text-lg font-bold text-emerald-300">
                  {flightHud.score}
                </div>
              </div>
            </div>

            <div className="mt-5 flex gap-2">
              <Button
                onClick={onExit}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-600 bg-slate-800 py-2.5 text-sm font-bold text-white transition hover:bg-slate-700"
              >
                <Wrench className="h-4 w-4" />
                Tweak Build
              </Button>
              <Button
                onClick={handleLaunch}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 py-2.5 text-sm font-bold text-white shadow-lg shadow-sky-500/20 transition hover:from-sky-400 hover:to-indigo-400"
              >
                <Rocket className="h-4 w-4" />
                Relaunch
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
