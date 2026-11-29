import { useState } from "react";
import { Label } from "@/lib/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/lib/ui/popover";
import { cn } from "@/lib/utils";
import {
  useActions,
  useLocalState,
  useUsedColors,
} from "@/stores/editor/useStore";
import BaseColorPicker from "@/components/shared/ColorPicker";
import Colors from "@/components/shared/Colors";

export const TOYBOX_PALETTES = [
  {
    id: "toybox",
    label: "Toybox",
    colors: [
      "#EF4444",
      "#F97316",
      "#FACC15",
      "#22C55E",
      "#3B82F6",
      "#8B5CF6",
      "#EC4899",
      "#FFFFFF",
      "#94A3B8",
      "#1E293B",
    ],
  },
  {
    id: "pastel",
    label: "Pastel",
    colors: [
      "#FDA4AF",
      "#FDBA74",
      "#FDE047",
      "#86EFAC",
      "#7DD3FC",
      "#C4B5FD",
      "#F9A8D4",
      "#FEF3C7",
      "#E2E8F0",
      "#A5B4FC",
    ],
  },
  {
    id: "neon",
    label: "Neon",
    colors: [
      "#FF006E",
      "#FF5400",
      "#FFBE0B",
      "#00F5D4",
      "#00BBF9",
      "#8338EC",
      "#FB5607",
      "#B5E48C",
      "#F8F9FA",
      "#111827",
    ],
  },
  {
    id: "nature",
    label: "Nature",
    colors: [
      "#15803D",
      "#65A30D",
      "#854D0E",
      "#A16207",
      "#D97706",
      "#0284C7",
      "#38BDF8",
      "#E7E5E4",
      "#78716C",
      "#44403C",
    ],
  },
] as const;

type onChange = (color: string) => void;

const UsedColors = ({ onChange }: { onChange: onChange }) => {
  const usedColors = useUsedColors();
  const { color } = useLocalState();
  if (!usedColors.length) return null;

  return (
    <div className="w-full">
      <Colors colors={usedColors} onSelect={onChange} active={color} />
    </div>
  );
};

export const ToyboxPalettePicker = ({
  onSelect,
}: {
  onSelect?: (color: string) => void;
}) => {
  const { setColor } = useActions();
  const { color } = useLocalState();
  const [paletteId, setPaletteId] = useState<string>("toybox");
  const [showAdvanced, setShowAdvanced] = useState(false);

  const activePalette =
    TOYBOX_PALETTES.find((p) => p.id === paletteId) ?? TOYBOX_PALETTES[0];

  const handleSelect = (nextColor: string) => {
    setColor(nextColor);
    onSelect?.(nextColor);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-1">
        <div className="flex gap-1">
          {TOYBOX_PALETTES.map((palette) => (
            <button
              key={palette.id}
              type="button"
              onClick={() => setPaletteId(palette.id)}
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-medium transition-colors",
                paletteId === palette.id
                  ? "bg-blue-500 text-white"
                  : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              )}
            >
              {palette.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="text-[11px] font-medium text-blue-600 hover:underline"
        >
          {showAdvanced ? "Swatches" : "Custom"}
        </button>
      </div>

      {showAdvanced ? (
        <BaseColorPicker color={color} onChange={handleSelect} />
      ) : (
        <div className="grid grid-cols-5 gap-2">
          {activePalette.colors.map((swatch) => (
            <button
              key={swatch}
              type="button"
              aria-label={`Color ${swatch}`}
              onClick={() => handleSelect(swatch)}
              className={cn(
                "h-9 w-full rounded-lg border-2 shadow-sm transition-transform active:scale-95",
                color.toLowerCase() === swatch.toLowerCase()
                  ? "scale-105 border-blue-500 ring-2 ring-blue-300"
                  : "border-white ring-1 ring-gray-200"
              )}
              style={{ backgroundColor: swatch }}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export const MobileColorPicker = () => {
  const { color } = useLocalState();
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Pick color"
          className="h-9 w-9 rounded-full border-2 border-white shadow ring-1 ring-gray-300"
          style={{ background: color }}
        />
      </PopoverTrigger>
      <PopoverContent
        style={{ width: "268px" }}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
        }}
      >
        <ToyboxPalettePicker onSelect={() => setOpen(false)} />
        <div className="my-3 border-b border-gray-100" />
        <UsedColors
          onChange={() => {
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
};

export const ColorPicker = () => {
  const { setColor } = useActions();
  const { color } = useLocalState();

  return (
    <div className="p-2">
      <Label>Color</Label>
      <div className="mt-1 flex flex-col gap-2">
        <ToyboxPalettePicker />
        <UsedColors onChange={setColor} />
      </div>
    </div>
  );
};
