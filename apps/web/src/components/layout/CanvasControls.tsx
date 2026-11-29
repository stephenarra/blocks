import { FlipHorizontal2, FlipVertical2, Orbit } from "lucide-react";
import { TOOL_LIST } from "@/components/editor/tools/registry";
import { useActions, useLocalState } from "@/stores/editor/useStore";
import Control from "../shared/Control";

const SELECTED_CLASSES = "bg-blue-500 text-white";

const CanvasControls = () => {
  const { setMode, toggleSymmetry } = useActions();
  const { mode, symmetry } = useLocalState();

  return (
    <div className="flex items-center">
      {TOOL_LIST.map((tool) => (
        <Control
          key={tool.id}
          className={mode === tool.id && SELECTED_CLASSES}
          onClick={() => {
            setMode(tool.id);
          }}
          Icon={tool.icon}
          label={tool.label}
          shortcut={tool.shortcut}
        />
      ))}
      <div className="mx-1 h-5 w-px bg-gray-200" />
      <Control
        className={symmetry.x && SELECTED_CLASSES}
        onClick={() => toggleSymmetry("x")}
        Icon={FlipHorizontal2}
        label="Mirror X"
        shortcut="Sym X"
      />
      <Control
        className={symmetry.z && SELECTED_CLASSES}
        onClick={() => toggleSymmetry("z")}
        Icon={FlipVertical2}
        label="Mirror Z"
        shortcut="Sym Z"
      />
      <Control
        className={symmetry.radial4 && SELECTED_CLASSES}
        onClick={() => toggleSymmetry("radial4")}
        Icon={Orbit}
        label="Radial 4× Symmetry"
        shortcut="4×"
      />
    </div>
  );
};

export default CanvasControls;
