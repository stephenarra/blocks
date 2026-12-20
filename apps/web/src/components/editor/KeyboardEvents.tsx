import { useEffect } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { STAMP_MODE, WIRE_MODE } from "@blocks/core";
import { useActions, useLocalState } from "@/stores/editor/useStore";
import { getVisibleTools } from "./tools/registry";

const isEditableTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
};

export default function KeyboardEvents() {
  const {
    undo,
    redo,
    removeSelected,
    setMode,
    rotatePart,
    cyclePartKind,
    focusCamera,
    stepWorkplaneY,
    setWorkplaneY,
    togglePerfHud,
  } = useActions();
  const { showExperimentalTools, hoverCubePosition, position } =
    useLocalState();

  useHotkeys("meta+z, ctrl+z", undo, { preventDefault: true });
  useHotkeys("meta+y, ctrl+y, meta+shift+z, ctrl+shift+z", redo, {
    preventDefault: true,
  });

  useHotkeys("backspace, delete", removeSelected, { preventDefault: true });
  useHotkeys("r", () => rotatePart("y", 1), { preventDefault: true });
  useHotkeys("shift+r", () => rotatePart("x", 1), { preventDefault: true });
  useHotkeys("q", () => cyclePartKind(1), { preventDefault: true });
  useHotkeys("shift+q", () => cyclePartKind(-1), { preventDefault: true });
  useHotkeys(
    "f",
    () => {
      const target = hoverCubePosition ?? position;
      if (target) focusCamera([...target]);
    },
    { preventDefault: true },
    [hoverCubePosition, position]
  );
  useHotkeys("shift+p", () => togglePerfHud(), { preventDefault: true });
  useHotkeys("[", () => stepWorkplaneY(-1), { preventDefault: true });
  useHotkeys("]", () => stepWorkplaneY(1), { preventDefault: true });
  useHotkeys("0", () => setWorkplaneY(0), { preventDefault: true });

  // Shift + Scroll wheel morphs the ghost shape right under the cursor without leaving the canvas
  useEffect(() => {
    const handleWheel = (event: WheelEvent) => {
      if (!event.shiftKey || isEditableTarget(event.target)) return;
      if (Math.abs(event.deltaY) < 4) return;
      event.preventDefault();
      cyclePartKind(event.deltaY > 0 ? 1 : -1);
    };
    window.addEventListener("wheel", handleWheel, { passive: false });
    return () => window.removeEventListener("wheel", handleWheel);
  }, [cyclePartKind]);

  // Drive tool shortcuts directly from visible tools (respects Labs toggle)
  useEffect(() => {
    const shortcutMap = new Map(
      getVisibleTools(showExperimentalTools)
        .filter((tool) => tool.id !== STAMP_MODE && tool.id !== WIRE_MODE)
        .map((tool) => [tool.shortcut.toLowerCase(), tool.id])
    );

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        isEditableTarget(event.target)
      ) {
        return;
      }
      const mode = shortcutMap.get(event.key.toLowerCase());
      if (mode) {
        event.preventDefault();
        setMode(mode);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [setMode, showExperimentalTools]);

  return null;
}
