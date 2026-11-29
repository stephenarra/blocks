import { useHotkeys } from "react-hotkeys-hook";
import { useActions } from "@/stores/editor/useStore";
import {
  BUCKET_MODE,
  COLOR_MODE,
  DRAW_MODE,
  ERASE_MODE,
  EXTRUDE_MODE,
  SELECT_MODE,
  SPHERE_MODE,
  STAMP_MODE,
} from "@/stores/editor/store";

export default function KeyboardEvents() {
  const { undo, redo, removeSelected, setMode, rotatePart } = useActions();

  useHotkeys("meta+z", undo, { preventDefault: true });
  useHotkeys("meta+y", redo, { preventDefault: true });

  useHotkeys("backspace", removeSelected, { preventDefault: true });
  useHotkeys("r", () => rotatePart("y", 1), { preventDefault: true });
  useHotkeys("shift+r", () => rotatePart("x", 1), { preventDefault: true });

  useHotkeys("v", () => setMode(SELECT_MODE), { preventDefault: true });
  useHotkeys("d", () => setMode(DRAW_MODE), { preventDefault: true });
  useHotkeys("s", () => setMode(STAMP_MODE), { preventDefault: true });
  useHotkeys("e", () => setMode(ERASE_MODE), { preventDefault: true });
  useHotkeys("c", () => setMode(COLOR_MODE), { preventDefault: true });
  useHotkeys("b", () => setMode(BUCKET_MODE), { preventDefault: true });
  useHotkeys("x", () => setMode(EXTRUDE_MODE), { preventDefault: true });
  useHotkeys("o", () => setMode(SPHERE_MODE), { preventDefault: true });

  return null;
}
