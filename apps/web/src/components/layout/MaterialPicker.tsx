import { MATERIAL_LIST } from "@blocks/core";
import { Label } from "@/lib/ui/label";
import { cn } from "@/lib/utils";
import { useActions, useLocalState } from "@/stores/editor/useStore";

export const MaterialPicker = () => {
  const { setMaterial } = useActions();
  const { material } = useLocalState();

  return (
    <div className="p-2">
      <Label>Material</Label>
      <div className="mt-1 grid grid-cols-5 gap-1">
        {MATERIAL_LIST.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setMaterial(item.id)}
            className={cn(
              "rounded border px-1.5 py-1 text-xs font-medium transition-colors",
              material === item.id
                ? "border-blue-500 bg-blue-500 text-white"
                : "border-gray-200 bg-white text-gray-700 hover:bg-gray-100"
            )}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  );
};
