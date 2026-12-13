import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Moon,
  Sun,
  Volume2,
  VolumeX,
  Pause,
  Play,
  Undo2,
  Redo2,
  RotateCcw,
  Map,
  Eye,
} from "lucide-react";
import {
  createCrossingMeadow,
  connectCrossing,
  crossingRoute,
  type CrossingRow,
} from "@blocks/core";
import { villageAudio } from "../villageAudio";
import { createStage, type Moment } from "./stage";
import styles from "./crossing.module.css";

const narration: Record<Moment, string> = {
  waiting:
    "The mouse is waiting. Tap the brook or draw across it to build a bridge.",
  walking: "The rabbit is coming to meet the mouse.",
  greeting: "She lowers her lantern to light the way.",
  homeward: "They carry the parcel home together.",
  delivered: "The parcel has arrived at Willow Cottage.",
};

export default function FirstCrossing() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<ReturnType<typeof createStage> | null>(null);
  const [history, setHistory] = useState<{
    steps: (CrossingRow | null)[];
    index: number;
  }>({ steps: [null], index: 0 });
  const row = history.steps[history.index] ?? null;
  const base = useMemo(createCrossingMeadow, []);
  const route = useMemo(
    () => crossingRoute(row === null ? base : connectCrossing(base, row)),
    [base, row]
  );
  const [close, setClose] = useState(false);
  const [paused, setPaused] = useState(false);
  const [dusk, setDusk] = useState(false);
  const [muted, setMuted] = useState(() => villageAudio.isMuted());
  const [moment, setMoment] = useState<Moment>("waiting");
  const [replay, setReplay] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!route) setClose(false);
  }, [route]);
  const edit = useCallback((next: CrossingRow | null) => {
    setHistory((prev) => {
      if (prev.steps[prev.index] === next) return prev;
      const steps = [...prev.steps.slice(0, prev.index + 1), next].slice(-40);
      return { steps, index: steps.length - 1 };
    });
    setPaused(false);
    if (next !== null) villageAudio.playPlacePath();
  }, []);
  useEffect(() => {
    if (!canvas.current) return;
    let active: ReturnType<typeof createStage>;
    try {
      active = createStage(canvas.current, edit, setMoment);
    } catch (err) {
      console.error(err);
      setFailed(true);
      return;
    }
    stage.current = active;
    // Defer until after initial paint and skip Strict Mode's probe mount.
    const prepare = requestAnimationFrame(() => villageAudio.prepare());
    return () => {
      cancelAnimationFrame(prepare);
      active.dispose();
      stage.current = null;
      villageAudio.dispose();
    };
  }, [edit]);
  useEffect(() => {
    stage.current?.set({ route, close, dusk, paused, replay });
  }, [route, close, dusk, paused, replay]);

  const rewind = (delta: number) =>
    setHistory((prev) => ({
      ...prev,
      index: Math.max(0, Math.min(prev.steps.length - 1, prev.index + delta)),
    }));
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        rewind(e.shiftKey ? 1 : -1);
      } else if (e.key === "Escape") setClose(false);
      else if (e.key === " " && e.target === document.body) {
        e.preventDefault();
        setPaused((v) => !v);
      }
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);

  return (
    <main
      className={styles.page}
      data-dusk={dusk}
      onClickCapture={() => villageAudio.unlock()}
      onPointerDown={(event) => {
        if (event.target === canvas.current) villageAudio.unlock();
      }}
    >
      <canvas
        ref={canvas}
        className={styles.canvas}
        aria-label="A mouse and a rabbit at Willow Brook. Drag the landscape to orbit, pinch or scroll to zoom."
      />
      <header className={styles.header}>
        <Link
          href="/village"
          className={styles.back}
          aria-label="Back to Village"
        >
          <ArrowLeft size={19} />
          <span>Village</span>
        </Link>
        <h1>The First Crossing</h1>
        <div className={styles.bar}>
          <button
            aria-label={paused ? "Resume" : "Pause"}
            onClick={() => setPaused(!paused)}
          >
            {paused ? <Play /> : <Pause />}
          </button>
          <button
            aria-label={dusk ? "Daylight" : "Dusk"}
            onClick={() => setDusk(!dusk)}
          >
            {dusk ? <Sun /> : <Moon />}
          </button>
          <button
            aria-label={muted ? "Unmute" : "Mute"}
            onClick={() => {
              villageAudio.setMuted(!muted);
              if (muted) villageAudio.unlock();
              setMuted(!muted);
            }}
          >
            {muted ? <VolumeX /> : <Volume2 />}
          </button>
        </div>
      </header>
      {failed ? (
        <p role="alert" className={styles.error}>
          This scene needs WebGL 2. Enable hardware acceleration and reload the
          page.
        </p>
      ) : (
        <footer className={styles.footer}>
          <p
            className={
              moment === "waiting" || moment === "delivered"
                ? styles.caption
                : "sr-only"
            }
            aria-live="polite"
          >
            {narration[moment]}
          </p>
          <div className={styles.bar}>
            <button
              aria-label="Undo"
              disabled={history.index === 0}
              onClick={() => rewind(-1)}
            >
              <Undo2 />
            </button>
            <button
              aria-label="Redo"
              disabled={history.index === history.steps.length - 1}
              onClick={() => rewind(1)}
            >
              <Redo2 />
            </button>
            {row === null ? (
              <button className={styles.primary} onClick={() => edit(11)}>
                Build bridge
              </button>
            ) : (
              <>
                <button
                  className={styles.primary}
                  onClick={() => setClose(!close)}
                >
                  {close ? <Map /> : <Eye />}
                  {close ? "Build view" : "Story view"}
                </button>
                <button
                  aria-label="Replay crossing"
                  onClick={() => {
                    setReplay((v) => v + 1);
                    setPaused(false);
                  }}
                >
                  <RotateCcw />
                </button>
                <button
                  onClick={() => {
                    edit(null);
                    setClose(false);
                  }}
                >
                  Remove
                </button>
              </>
            )}
          </div>
        </footer>
      )}
    </main>
  );
}
