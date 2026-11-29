import { Copy, Pipette, RotateCw, Trash2, X } from "lucide-react";
import {
  useActions,
  useLocalState,
  useSharedState,
} from "@/stores/editor/useStore";

const formatFactor = (n: number) => (n === 0.5 ? "½" : String(n));

/**
 * Floating Contextual Action Ring/Bar shown whenever 1+ parts are selected.
 * Provides 1-tap Rotate, Stretch X/Y/Z (non-uniform dimensions), Duplicate, Eyedropper, and Delete.
 */
export const ContextualPartBar = () => {
  const { selected, playMode } = useLocalState();
  const { parts } = useSharedState();
  const {
    rotatePart,
    stretchSelected,
    duplicateSelected,
    pickFromSelected,
    removeSelected,
    selectCubes,
  } = useActions();

  if (playMode || selected.length === 0) return null;

  const firstPart = selected[0] ? parts[selected[0]] : undefined;
  const scale = firstPart?.scale ?? [1, 1, 1];

  return (
    <div
      data-testid="contextual-part-bar"
      className="pointer-events-auto absolute bottom-14 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-full border border-blue-200/90 bg-white/95 px-2 py-1 shadow-xl backdrop-blur-md"
    >
      <span className="px-1.5 text-[11px] font-bold text-blue-600">
        {selected.length} {selected.length === 1 ? "part" : "parts"}
      </span>

      <div className="h-4 w-px bg-gray-200" />

      {/* Rotate 90° */}
      <button
        type="button"
        onClick={() => rotatePart("y", 1)}
        title="Rotate 90° (R)"
        className="flex h-7 items-center gap-1 rounded-full px-2 text-xs font-semibold text-gray-700 transition-colors hover:bg-gray-100 active:scale-95"
      >
        <RotateCw className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Rotate</span>
      </button>

      {/* Pull-to-Stretch Axis Buttons */}
      <div className="flex items-center gap-0.5 rounded-full bg-gray-100 p-0.5 text-[11px] font-bold">
        <button
          type="button"
          onClick={() => stretchSelected("x")}
          title="Stretch width (X)"
          className="rounded-full px-2 py-0.5 text-rose-600 transition-colors hover:bg-white"
        >
          X:{formatFactor(scale[0])}×
        </button>
        <button
          type="button"
          onClick={() => stretchSelected("y")}
          title="Stretch height (Y)"
          className="rounded-full px-2 py-0.5 text-emerald-600 transition-colors hover:bg-white"
        >
          Y:{formatFactor(scale[1])}×
        </button>
        <button
          type="button"
          onClick={() => stretchSelected("z")}
          title="Stretch length (Z)"
          className="rounded-full px-2 py-0.5 text-blue-600 transition-colors hover:bg-white"
        >
          Z:{formatFactor(scale[2])}×
        </button>
      </div>

      {/* Duplicate */}
      <button
        type="button"
        onClick={duplicateSelected}
        title="Duplicate upward"
        className="flex h-7 w-7 items-center justify-center rounded-full text-gray-700 transition-colors hover:bg-gray-100 active:scale-95"
      >
        <Copy className="h-3.5 w-3.5" />
      </button>

      {/* Eyedropper */}
      <button
        type="button"
        onClick={pickFromSelected}
        title="Match color, material & shape"
        className="flex h-7 w-7 items-center justify-center rounded-full text-gray-700 transition-colors hover:bg-gray-100 active:scale-95"
      >
        <Pipette className="h-3.5 w-3.5" />
      </button>

      {/* Delete */}
      <button
        type="button"
        onClick={removeSelected}
        title="Delete selected (Backspace)"
        className="flex h-7 w-7 items-center justify-center rounded-full text-rose-600 transition-colors hover:bg-rose-50 active:scale-95"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>

      {/* Clear Selection */}
      <button
        type="button"
        onClick={() => selectCubes([])}
        title="Clear selection"
        className="flex h-6 w-6 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
};
