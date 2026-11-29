import { listStampDefinitions } from "@blocks/core";
import { Label } from "@/lib/ui/label";
import { cn } from "@/lib/utils";
import { STAMP_MODE } from "@/stores/editor/store";
import { useActions, useLocalState } from "@/stores/editor/useStore";

const KITBASH_STAMPS = listStampDefinitions().filter(
  (s) => s.category !== "chassis"
);
const STARTER_CHASSIS = listStampDefinitions("chassis");

export const StampPicker = () => {
  const { setStampId, setMode, placeStamp, focusCamera } = useActions();
  const { activeStampId, mode } = useLocalState();

  return (
    <div className="space-y-3 p-2">
      {/* Starter Chassis — 1-click spawn at center */}
      <div>
        <div className="flex items-center justify-between">
          <Label>Starter Chassis</Label>
          <span className="text-[10px] font-medium text-gray-400">
            1-click spawn
          </span>
        </div>
        <div className="mt-1 grid grid-cols-2 gap-1">
          {STARTER_CHASSIS.map((chassis) => (
            <button
              key={chassis.id}
              type="button"
              onClick={() => {
                placeStamp([0, 0, 0], chassis.id);
                focusCamera([0, 1, 0]);
              }}
              className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-2 py-1.5 text-left text-xs font-semibold text-indigo-800 transition-colors hover:bg-indigo-100 active:scale-95"
            >
              {chassis.label}
            </button>
          ))}
        </div>
      </div>

      {/* Kitbash Stamps */}
      <div>
        <Label>Kitbash Stamps</Label>
        <div className="mt-1 grid grid-cols-4 gap-1">
          {KITBASH_STAMPS.map((stamp) => {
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
    </div>
  );
};
