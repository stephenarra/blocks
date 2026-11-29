import { listStampDefinitions } from "@blocks/core";
import { Label } from "@/lib/ui/label";
import { cn } from "@/lib/utils";
import { STAMP_MODE } from "@/stores/editor/store";
import { useActions, useLocalState } from "@/stores/editor/useStore";

const STAMPS = listStampDefinitions();

export const StampPicker = () => {
  const { setStampId, setMode } = useActions();
  const { activeStampId, mode } = useLocalState();

  return (
    <div className="p-2">
      <Label>Kitbash Stamps</Label>
      <div className="mt-1 grid grid-cols-4 gap-1">
        {STAMPS.map((stamp) => {
          const active = mode === STAMP_MODE && activeStampId === stamp.id;
          return (
            <button
              key={stamp.id}
              type="button"
              onClick={() => {
                setStampId(stamp.id);
                setMode(STAMP_MODE);
              }}
              className={cn(
                "rounded border px-1.5 py-1 text-xs font-medium transition-colors",
                active
                  ? "border-blue-500 bg-blue-500 text-white"
                  : "border-gray-200 bg-white text-gray-700 hover:bg-gray-100"
              )}
            >
              {stamp.label}
            </button>
          );
        })}
      </div>
    </div>
  );
};
