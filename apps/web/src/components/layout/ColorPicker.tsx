import { useState } from "react";
import {
  CURATED_PALETTES,
  DEFAULT_PALETTE_FAMILY_ID,
  type PaletteFamilyId,
} from "@blocks/core";
import { Button } from "@ui-sdk/react/button";
import {
  ColorPicker as UiColorPicker,
  ColorPickerArea,
  ColorPickerAreaThumb,
  ColorPickerEyeDropper,
  ColorPickerInput,
  ColorPickerSlider,
  ColorPickerSliderThumb,
} from "@ui-sdk/react/color-picker";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { Pipette } from "lucide-react";
import { Label } from "@/lib/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/lib/ui/popover";
import { cn } from "@/lib/utils";
import {
  useActions,
  useLocalState,
  useUsedColors,
} from "@/stores/editor/useStore";
import Colors from "@/components/shared/Colors";

/** Compatible stand-in for the old Tailwind palette list. */
export const TOYBOX_PALETTES = CURATED_PALETTES.map((family) => ({
  id: family.id,
  label: family.label,
  colors: family.swatches.map((swatch) => swatch.hex),
}));

type onChange = (color: string) => void;

const sameHex = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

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

const isPaletteFamilyId = (value: string): value is PaletteFamilyId =>
  CURATED_PALETTES.some((family) => family.id === value);

export const ToyboxPalettePicker = ({
  onSelect,
  paletteId: paletteIdProp,
  onPaletteChange,
  allowCustom = true,
  forceAdvanced = false,
}: {
  onSelect?: (color: string) => void;
  paletteId?: PaletteFamilyId;
  onPaletteChange?: (id: PaletteFamilyId) => void;
  allowCustom?: boolean;
  forceAdvanced?: boolean;
}) => {
  const { setColor } = useActions();
  const { color } = useLocalState();
  const [uncontrolledId, setUncontrolledId] = useState<PaletteFamilyId>(
    DEFAULT_PALETTE_FAMILY_ID
  );
  const [showAdvanced, setShowAdvanced] = useState(forceAdvanced);
  const paletteId = paletteIdProp ?? uncontrolledId;
  const activePalette =
    CURATED_PALETTES.find((family) => family.id === paletteId) ??
    CURATED_PALETTES[0]!;

  const setPaletteId = (next: PaletteFamilyId) => {
    onPaletteChange?.(next);
    if (paletteIdProp === undefined) setUncontrolledId(next);
  };

  const handleSelect = (nextColor: string) => {
    setColor(nextColor);
    onSelect?.(nextColor);
  };

  const advanced = allowCustom && (forceAdvanced || showAdvanced);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-1">
        <SegmentedControl
          aria-label="Color family"
          value={paletteId}
          onValueChange={(value) => {
            if (value && isPaletteFamilyId(value)) setPaletteId(value);
          }}
          className="grid flex-1 grid-cols-4 rounded-full bg-slate-100 p-0.5"
        >
          <SegmentedControlIndicator className="rounded-full bg-white shadow-sm" />
          {CURATED_PALETTES.map((palette) => (
            <SegmentedControlItem
              key={palette.id}
              value={palette.id}
              className="rounded-full py-1 text-[11px] font-semibold text-slate-600 data-checked:text-slate-900"
            >
              {palette.label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
        {allowCustom && !forceAdvanced && (
          <Button
            onClick={() => setShowAdvanced((value) => !value)}
            className="h-7 shrink-0 rounded-full border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
          >
            {advanced ? "Swatches" : "Custom"}
          </Button>
        )}
      </div>

      <div className="grid grid-cols-4 gap-2">
        {activePalette.swatches.map((swatch) => {
          const selected = sameHex(color, swatch.hex);
          return (
            <Button
              key={`${activePalette.id}-${swatch.hex}`}
              aria-label={`Color ${swatch.name}`}
              onClick={() => handleSelect(swatch.hex)}
              className={cn(
                "h-9 w-full rounded-lg border-2 p-0 shadow-sm transition-transform active:scale-95",
                selected
                  ? "scale-105 border-slate-900 ring-2 ring-slate-900/30"
                  : "border-white ring-1 ring-slate-200"
              )}
              style={{ backgroundColor: swatch.hex }}
            />
          );
        })}
      </div>

      {advanced && (
        <UiColorPicker
          aria-label="Custom color"
          value={color}
          format="hex"
          onValueChange={(next) => handleSelect(next)}
          className="flex flex-col gap-2.5"
        >
          <ColorPickerArea className="h-36 w-full rounded-xl">
            <ColorPickerAreaThumb />
          </ColorPickerArea>
          <ColorPickerSlider channel="hue" className="h-3.5 rounded-full">
            <ColorPickerSliderThumb />
          </ColorPickerSlider>
          <div className="flex items-center gap-2">
            <ColorPickerInput
              aria-label="Hex color"
              className="flex-1 rounded-lg font-mono text-xs"
            />
            <ColorPickerEyeDropper
              aria-label="Pick color from screen"
              className="rounded-lg data-unsupported:hidden"
            >
              <Pipette className="h-4 w-4" aria-hidden="true" />
            </ColorPickerEyeDropper>
          </div>
        </UiColorPicker>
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

export const ColorPicker = ({
  paletteId,
  onPaletteChange,
  allowCustom = true,
  forceAdvanced = false,
  bare = false,
  onSelect,
}: {
  paletteId?: PaletteFamilyId;
  onPaletteChange?: (id: PaletteFamilyId) => void;
  allowCustom?: boolean;
  forceAdvanced?: boolean;
  bare?: boolean;
  onSelect?: (color: string) => void;
}) => {
  const { setColor } = useActions();

  return (
    <div className={bare ? "flex flex-col gap-2" : "p-2"}>
      {!bare && <Label>Color</Label>}
      <div className={bare ? "flex flex-col gap-2" : "mt-1 flex flex-col gap-2"}>
        <ToyboxPalettePicker
          paletteId={paletteId}
          onPaletteChange={onPaletteChange}
          allowCustom={allowCustom}
          forceAdvanced={forceAdvanced}
          onSelect={onSelect}
        />
        <UsedColors
          onChange={(next) => {
            setColor(next);
            onSelect?.(next);
          }}
        />
      </div>
    </div>
  );
};
