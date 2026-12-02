import {
  assemblyToStampDefinition,
  listStampDefinitions,
  registerStamp,
} from "@blocks/core";
import { Label } from "@/lib/ui/label";
import { cn } from "@/lib/utils";
import { STAMP_MODE } from "@/stores/editor/store";
import {
  useActions,
  useAssemblies,
  useLocalState,
} from "@/stores/editor/useStore";

export const StampPicker = () => {
  const { setStampId, setMode } = useActions();
  const { activeStampId, mode } = useLocalState();
  const assemblies = useAssemblies();
  const builtinSymbols = listStampDefinitions().filter(
    (s) => s.category !== "custom"
  );
  const myParts = assemblies.filter((a) => a.tags?.includes("kitbash"));

  return (
    <div className="space-y-2 p-2">
      {myParts.length > 0 && (
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <Label>My Parts</Label>
            <span className="text-[10px] font-medium text-purple-500">
              Kitbash modules
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1">
            {myParts.map((assembly) => {
              const stampDef = assemblyToStampDefinition(assembly);
              const active = mode === STAMP_MODE && activeStampId === stampDef.id;
              return (
                <button
                  key={assembly.id}
                  type="button"
                  onClick={() => {
                    registerStamp(stampDef);
                    setStampId(stampDef.id);
                    setMode(STAMP_MODE);
                  }}
                  className={cn(
                    "truncate rounded border px-1.5 py-1 text-xs font-semibold transition-colors",
                    active
                      ? "border-purple-600 bg-purple-600 text-white"
                      : "border-purple-200 bg-purple-50/70 text-purple-800 hover:bg-purple-100"
                  )}
                >
                  {assembly.name}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className="flex items-center justify-between">
        <Label>Kits &amp; Objects</Label>
        <span className="text-[10px] font-medium text-gray-400">
          Prefabs &amp; kits
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1">
        {builtinSymbols.map((symbol) => {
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
