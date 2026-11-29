import { useEffect } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { useActions } from "@/stores/editor/useStore";
import { TOOL_LIST } from "./tools/registry";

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
  const { undo, redo, removeSelected, setMode, rotatePart } = useActions();

  useHotkeys("meta+z, ctrl+z", undo, { preventDefault: true });
  useHotkeys("meta+y, ctrl+y, meta+shift+z, ctrl+shift+z", redo, {
    preventDefault: true,
  });

  useHotkeys("backspace, delete", removeSelected, { preventDefault: true });
  useHotkeys("r", () => rotatePart("y", 1), { preventDefault: true });
  useHotkeys("shift+r", () => rotatePart("x", 1), { preventDefault: true });

  // Drive tool shortcuts directly from TOOL_LIST so adding a tool never requires editing this file
  useEffect(() => {
    const shortcutMap = new Map(
      TOOL_LIST.map((tool) => [tool.shortcut.toLowerCase(), tool.id])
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
  }, [setMode]);

  return null;
}
