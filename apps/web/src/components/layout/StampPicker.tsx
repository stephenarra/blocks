import { listStampDefinitions } from "@blocks/core";
import { Label } from "@/lib/ui/label";
import { cn } from "@/lib/utils";
import { STAMP_MODE } from "@/stores/editor/store";
import { useActions, useLocalState } from "@/stores/editor/useStore";

const ALL_SYMBOLS = listStampDefinitions();

export const StampPicker = () => {
  const { setStampId, setMode } = useActions();
  const { activeStampId, mode } = useLocalState();

  return (
    <div className="space-y-2 p-2">
      <div className="flex items-center justify-between">
        <Label>Symbols</Label>
        <span className="text-[10px] font-medium text-gray-400">
          Reusable assemblies
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1">
        {ALL_SYMBOLS.map((symbol) => {
          const active = mode === STAMP_MODE && activeStampId === symbol.id;
          return (
            <button
              key={symbol.id}
              type="button"
              onClick={() => {
                setStampId(symbol.id);
                setMode(STAMP_MODE);
              }}
              className={cn(
                "truncate rounded border px-1.5 py-1 text-xs font-medium transition-colors",
                active
                  ? "border-purple-600 bg-purple-600 text-white"
                  : "border-gray-200 bg-white text-gray-700 hover:bg-gray-100"
              )}
            >
              {symbol.label}
            </button>
          );
        })}
      </div>
    </div>
  );
};
