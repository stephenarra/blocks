"use client";

import { useEffect, useRef, useState } from "react";
import {
  BoxSelect,
  Camera,
  Check,
  Compass,
  Download,
  FlaskConical,
  FolderOpen,
  Layers as LayersIcon,
  Minus,
  Moon,
  Plus,
  RotateCcw,
  Sparkles,
  Sun,
  Sunrise,
  Upload,
  Waves,
  X,
} from "lucide-react";
import {
  dockPolicy,
  getExperienceProfile,
  MATERIAL_LIST,
  migrateSceneState,
  WORLD_PRESET_LIST,
  type DockPolicy,
  type MaterialId,
} from "@blocks/core";
import { Button } from "@ui-sdk/react/button";
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@ui-sdk/react/drawer";
import { Field, FieldDescription, FieldLabel } from "@ui-sdk/react/field";
import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
} from "@ui-sdk/react/number-input";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { toast } from "@ui-sdk/react/toast";
import {
  ADVANCED_TOOLS,
  EXPERIMENTAL_TOOLS,
} from "@/components/editor/tools/registry";
import {
  ENVIRONMENT_LIST,
  isEnvironmentPresetId,
  type EnvironmentPresetId,
} from "@/components/editor/environments";
import {
  downloadSceneAsGlb,
  downloadSceneAsNetlist,
  downloadSceneAsObj,
  downloadSceneAsVox,
  importFilesToScene,
} from "@/lib/sceneIO";
import { cn } from "@/lib/utils";
import { WIRE_MODE } from "@/stores/editor/store";
import {
  useActions,
  useLocalState,
  useSharedState,
  useUndoStack,
} from "@/stores/editor/useStore";
import Layers from "./Layers";
import { PartInspector } from "./PartInspector";

const LABS_STORAGE_KEY = "blocks:show-experimental-tools";

const ENV_ICONS: Record<EnvironmentPresetId, typeof Sun> = {
  diorama: Sunrise,
  harbor: Waves,
  studio: Sun,
  toybox: Sparkles,
  night: Moon,
};

interface StudioDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  policy?: DockPolicy;
}

const isMaterialId = (value: string): value is MaterialId =>
  MATERIAL_LIST.some((item) => item.id === value);

export const StudioDrawer = ({
  open,
  onOpenChange,
  policy = dockPolicy(getExperienceProfile("studio")),
}: StudioDrawerProps) => {
  const [coverSaved, setCoverSaved] = useState(false);
  const [importing, setImporting] = useState(false);
  const [voxelResolution, setVoxelResolution] = useState(32);
  const [smoothSlopes, setSmoothSlopes] = useState(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const {
    dispatch,
    setMode,
    toggleSymmetry,
    setBuildDragStyle,
    setWorkplaneY,
    setEnvironment,
    setMaterial,
    undo,
    redo,
    captureHeroCamera,
    setHeroCamera,
    setWorldBounds,
    setTurntableMode,
    toggleSound,
    recenterCamera,
    setShowExperimentalTools,
    togglePerfHud,
  } = useActions();
  const {
    mode,
    symmetry,
    material,
    buildDragStyle,
    workplaneY,
    environment,
    turntableMode,
    soundEnabled,
    showExperimentalTools,
    showPerfHud,
  } = useLocalState();
  const sharedState = useSharedState();
  const { undoStack, redoStack } = useUndoStack();
  const { bounds } = sharedState;
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const update = () => setIsMobile(window.innerWidth < 768);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  const activePresetId =
    bounds === null
      ? "unbounded"
      : bounds.max[0] <= 8
        ? "workshop"
        : "diorama";

  const handleImportFiles = async (fileList: FileList) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setImporting(true);
    try {
      const nextScene = await importFilesToScene(files, {
        resolution: voxelResolution,
        smoothSlopes,
      });
      dispatch({ type: "restore_scene", state: nextScene });
      toast.success(
        `Imported ${files[0]!.name} (${Object.keys(nextScene.parts).length} parts)`
      );
      onOpenChange(false);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to import model file"
      );
    } finally {
      setImporting(false);
    }
  };

  const handleToggleLabs = (checked: boolean) => {
    setShowExperimentalTools(checked);
    try {
      window.localStorage.setItem(LABS_STORAGE_KEY, checked ? "1" : "0");
    } catch {
      // ignore storage errors
    }
  };

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      side={isMobile ? "bottom" : "right"}
    >
      <DrawerBackdrop className="bg-slate-900/25 backdrop-blur-[2px]" />
      <DrawerContent
        initialFocus="content"
        className={cn(
          "flex flex-col border-slate-200/90 shadow-2xl",
          isMobile
            ? "max-h-[82dvh] rounded-t-3xl border-t pb-[env(safe-area-inset-bottom)]"
            : "h-full w-[340px] max-w-[92vw] border-l"
        )}
      >
        {isMobile && (
          <div
            aria-hidden="true"
            className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-slate-300"
          />
        )}

        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <div>
            <DrawerTitle className="text-base font-bold text-slate-900">
              Studio &amp; More
            </DrawerTitle>
            <DrawerDescription className="text-xs text-slate-500">
              Precision sculpting, symmetry, scene &amp; labs
            </DrawerDescription>
          </div>
          <DrawerClose
            aria-label="Close studio drawer"
            className="flex h-8 w-8 items-center justify-center rounded-full border-none bg-slate-100 text-slate-600 hover:bg-slate-200"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </DrawerClose>
        </div>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-4">
          {isMobile && (
            <section className="space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                History
              </h3>
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  aria-label="Undo"
                  disabled={!undoStack.length}
                  onClick={undo}
                  className="h-9 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-35"
                >
                  Undo
                </Button>
                <Button
                  aria-label="Redo"
                  disabled={!redoStack.length}
                  onClick={redo}
                  className="h-9 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-35"
                >
                  Redo
                </Button>
              </div>
            </section>
          )}

          {policy.reveal.inspector && (
            <PartInspector embedded showWires={policy.reveal.wires} />
          )}

          {policy.reveal.materials && (
            <section className="space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Materials
              </h3>
              <SegmentedControl
                aria-label="Drawer material finish"
                value={material}
                onValueChange={(value) => {
                  if (value && isMaterialId(value)) setMaterial(value);
                }}
                className="grid grid-cols-5 rounded-full bg-slate-100 p-0.5"
              >
                <SegmentedControlIndicator className="rounded-full bg-white shadow-sm" />
                {MATERIAL_LIST.map((item) => (
                  <SegmentedControlItem
                    key={item.id}
                    value={item.id}
                    className="rounded-full py-1.5 text-[11px] font-semibold text-slate-600 data-checked:text-blue-600"
                  >
                    {item.label}
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>
            </section>
          )}

          {policy.reveal.wires && (
            <section className="space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Wires
              </h3>
              <Button
                aria-label="Wire parts"
                onClick={() => {
                  setMode(WIRE_MODE);
                  onOpenChange(false);
                }}
                className={cn(
                  "flex h-9 w-full items-center justify-center rounded-xl border text-xs font-semibold",
                  mode === WIRE_MODE
                    ? "border-cyan-700 bg-cyan-700 text-white"
                    : "border-cyan-200 bg-cyan-50 text-cyan-800 hover:bg-cyan-100"
                )}
              >
                Wire parts
              </Button>
            </section>
          )}

          {policy.reveal.symmetry && (
          <section className="space-y-3">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Symmetry
            </h3>
            <div className="space-y-2.5 rounded-2xl border border-slate-100 bg-slate-50/70 p-3">
              <Field className="flex flex-row items-center justify-between gap-3">
                <div>
                  <FieldLabel className="text-xs font-semibold text-slate-800">
                    Mirror X
                  </FieldLabel>
                  <FieldDescription className="text-[11px] text-slate-500">
                    Reflect blocks left &amp; right
                  </FieldDescription>
                </div>
                <Switch
                  checked={Boolean(symmetry.x)}
                  onCheckedChange={() => toggleSymmetry("x")}
                >
                  <SwitchThumb />
                </Switch>
              </Field>

              <Field className="flex flex-row items-center justify-between gap-3">
                <div>
                  <FieldLabel className="text-xs font-semibold text-slate-800">
                    Mirror Z
                  </FieldLabel>
                  <FieldDescription className="text-[11px] text-slate-500">
                    Reflect blocks front &amp; back
                  </FieldDescription>
                </div>
                <Switch
                  checked={Boolean(symmetry.z)}
                  onCheckedChange={() => toggleSymmetry("z")}
                >
                  <SwitchThumb />
                </Switch>
              </Field>

              <Field className="flex flex-row items-center justify-between gap-3">
                <div>
                  <FieldLabel className="text-xs font-semibold text-slate-800">
                    4× Radial
                  </FieldLabel>
                  <FieldDescription className="text-[11px] text-slate-500">
                    Place 4 symmetric fins or wheels at once
                  </FieldDescription>
                </div>
                <Switch
                  checked={Boolean(symmetry.radial4)}
                  onCheckedChange={() => toggleSymmetry("radial4")}
                >
                  <SwitchThumb />
                </Switch>
              </Field>
            </div>
          </section>
          )}

          <section className="space-y-3">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Sculpting &amp; Elevation
            </h3>

            <div className="space-y-3 rounded-2xl border border-slate-100 bg-slate-50/70 p-3">
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-700">
                  Drag Gesture
                </div>
                <SegmentedControl
                  aria-label="Drag gesture style"
                  value={buildDragStyle}
                  onValueChange={(value) => {
                    if (
                      value === "sculpt" ||
                      value === "brush" ||
                      value === "box"
                    ) {
                      setBuildDragStyle(value);
                    }
                  }}
                  className="grid grid-cols-3 rounded-full bg-slate-200/70 p-0.5"
                >
                  <SegmentedControlIndicator className="rounded-full bg-white shadow-sm" />
                  <SegmentedControlItem
                    value="sculpt"
                    className="flex items-center justify-center gap-1 rounded-full py-1.5 text-xs font-semibold text-slate-600 data-checked:text-blue-600"
                  >
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    <span>Sculpt</span>
                  </SegmentedControlItem>
                  <SegmentedControlItem
                    value="brush"
                    className="flex items-center justify-center gap-1 rounded-full py-1.5 text-xs font-semibold text-slate-600 data-checked:text-blue-600"
                  >
                    <LayersIcon className="h-3 w-3" aria-hidden="true" />
                    <span>2D Slice</span>
                  </SegmentedControlItem>
                  <SegmentedControlItem
                    value="box"
                    className="flex items-center justify-center gap-1 rounded-full py-1.5 text-xs font-semibold text-slate-600 data-checked:text-blue-600"
                  >
                    <BoxSelect className="h-3 w-3" aria-hidden="true" />
                    <span>Box</span>
                  </SegmentedControlItem>
                </SegmentedControl>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <div>
                  <div className="text-xs font-semibold text-slate-800">
                    Workplane Height (Y)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Raise floor slice · [ / ] keys
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <NumberInput
                    aria-label="Workplane height"
                    value={workplaneY}
                    min={0}
                    max={32}
                    step={1}
                    onValueChange={(val) => {
                      if (typeof val === "number" && !Number.isNaN(val)) {
                        setWorkplaneY(val);
                      }
                    }}
                  >
                    <NumberInputGroup className="flex items-center rounded-full border border-slate-200 bg-white">
                      <NumberInputDecrement
                        aria-label="Lower workplane"
                        className="h-7 w-7 border-none"
                      >
                        <Minus className="h-3 w-3" aria-hidden="true" />
                      </NumberInputDecrement>
                      <NumberInputControl className="w-10 border-none text-center text-xs font-bold tabular-nums" />
                      <NumberInputIncrement
                        aria-label="Raise workplane"
                        className="h-7 w-7 border-none"
                      >
                        <Plus className="h-3 w-3" aria-hidden="true" />
                      </NumberInputIncrement>
                    </NumberInputGroup>
                  </NumberInput>
                  {workplaneY > 0 && (
                    <Button
                      aria-label="Reset workplane to ground"
                      onClick={() => setWorkplaneY(0)}
                      className="h-7 rounded-full border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                    >
                      0
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Scene &amp; Camera
            </h3>

            <div className="space-y-3 rounded-2xl border border-slate-100 bg-slate-50/70 p-3">
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-700">
                  Lighting &amp; Atmosphere
                </div>
                <SegmentedControl
                  aria-label="Scene lighting"
                  value={sharedState.environmentId ?? environment}
                  onValueChange={(value) => {
                    if (value && isEnvironmentPresetId(value)) {
                      setEnvironment(value);
                    }
                  }}
                  className="grid grid-cols-3 rounded-full bg-slate-200/70 p-0.5"
                >
                  <SegmentedControlIndicator className="rounded-full bg-white shadow-sm" />
                  {ENVIRONMENT_LIST.map((env) => {
                    const Icon = ENV_ICONS[env.id] ?? Sun;
                    return (
                      <SegmentedControlItem
                        key={env.id}
                        value={env.id}
                        className="flex items-center justify-center gap-1 rounded-full py-1.5 text-xs font-semibold text-slate-600 data-checked:text-blue-600"
                      >
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{env.label}</span>
                      </SegmentedControlItem>
                    );
                  })}
                </SegmentedControl>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">
                    Postcard Cover View
                  </span>
                  {sharedState.heroCamera && (
                    <button
                      type="button"
                      onClick={() => setHeroCamera(null)}
                      className="text-[11px] font-semibold text-slate-400 hover:text-rose-500"
                    >
                      Reset
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    captureHeroCamera();
                    setCoverSaved(true);
                    setTimeout(() => setCoverSaved(false), 1800);
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-blue-300 hover:text-blue-600"
                >
                  {coverSaved ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                      <span>Cover View Saved!</span>
                    </>
                  ) : (
                    <>
                      <Camera className="h-3.5 w-3.5" />
                      <span>
                        {sharedState.heroCamera
                          ? "Update Cover View"
                          : "Set Current View as Cover"}
                      </span>
                    </>
                  )}
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-700">
                  Canvas Size
                </div>
                <SegmentedControl
                  aria-label="Canvas bounds"
                  value={activePresetId}
                  onValueChange={(value) => {
                    const preset = WORLD_PRESET_LIST.find((p) => p.id === value);
                    if (preset) setWorldBounds(preset.bounds);
                  }}
                  className="grid grid-cols-3 rounded-full bg-slate-200/70 p-0.5"
                >
                  <SegmentedControlIndicator className="rounded-full bg-white shadow-sm" />
                  {WORLD_PRESET_LIST.map((preset) => (
                    <SegmentedControlItem
                      key={preset.id}
                      value={preset.id}
                      className="rounded-full py-1.5 text-[11px] font-semibold text-slate-600 data-checked:text-blue-600"
                    >
                      {preset.label.split(" ")[0]}
                    </SegmentedControlItem>
                  ))}
                </SegmentedControl>
              </div>

              <Field className="flex flex-row items-center justify-between gap-3 pt-1">
                <div>
                  <FieldLabel className="text-xs font-semibold text-slate-800">
                    Horizon Lock
                  </FieldLabel>
                  <FieldDescription className="text-[11px] text-slate-500">
                    Keep camera upright like a turntable
                  </FieldDescription>
                </div>
                <Switch
                  checked={turntableMode}
                  onCheckedChange={setTurntableMode}
                >
                  <SwitchThumb />
                </Switch>
              </Field>

              <Field className="flex flex-row items-center justify-between gap-3">
                <div>
                  <FieldLabel className="text-xs font-semibold text-slate-800">
                    Toybox Sounds
                  </FieldLabel>
                  <FieldDescription className="text-[11px] text-slate-500">
                    Tactile pop &amp; snap foley
                  </FieldDescription>
                </div>
                <Switch
                  checked={soundEnabled}
                  onCheckedChange={toggleSound}
                >
                  <SwitchThumb />
                </Switch>
              </Field>

              <Button
                onClick={() => {
                  recenterCamera();
                  toast("Camera recentered");
                }}
                className="flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Recenter Camera</span>
              </Button>
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Precision Tools
            </h3>
            <div className="grid grid-cols-2 gap-1.5">
              {ADVANCED_TOOLS.map((tool) => {
                const Icon = tool.icon;
                const active = mode === tool.id;
                return (
                  <Button
                    key={tool.id}
                    onClick={() => {
                      setMode(tool.id);
                      onOpenChange(false);
                    }}
                    className={cn(
                      "flex h-10 items-center justify-between rounded-xl border px-3 text-xs font-semibold",
                      active
                        ? "border-blue-600 bg-blue-600 text-white hover:bg-blue-700"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    )}
                  >
                    <span className="flex items-center gap-1.5">
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{tool.label}</span>
                    </span>
                    <kbd className="rounded bg-black/10 px-1.5 py-0.5 text-[10px]">
                      {tool.shortcut}
                    </kbd>
                  </Button>
                );
              })}
            </div>
          </section>

          {policy.reveal.layers && (
            <section className="space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Layers
              </h3>
              <div className="rounded-2xl border border-slate-100 bg-slate-50/70 p-1">
                <Layers />
              </div>
            </section>
          )}

          <section className="space-y-3 pb-4">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Labs
            </h3>

            <div className="space-y-3 rounded-2xl border border-slate-100 bg-slate-50/70 p-3">
              <Field className="flex flex-row items-center justify-between gap-3">
                <div className="flex items-start gap-2">
                  <FlaskConical
                    className="mt-0.5 h-4 w-4 shrink-0 text-amber-500"
                    aria-hidden="true"
                  />
                  <div>
                    <FieldLabel className="text-xs font-semibold text-slate-800">
                      Experimental Tools
                    </FieldLabel>
                    <FieldDescription className="text-[11px] text-slate-500">
                      Sphere fill, flood fill &amp; perf telemetry
                    </FieldDescription>
                  </div>
                </div>
                <Switch
                  checked={showExperimentalTools}
                  onCheckedChange={handleToggleLabs}
                >
                  <SwitchThumb />
                </Switch>
              </Field>

              {showExperimentalTools && (
                <div className="space-y-2 border-t border-slate-200/70 pt-2.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    {EXPERIMENTAL_TOOLS.map((tool) => {
                      const Icon = tool.icon;
                      const active = mode === tool.id;
                      return (
                        <Button
                          key={tool.id}
                          onClick={() => {
                            setMode(tool.id);
                            onOpenChange(false);
                          }}
                          className={cn(
                            "flex h-9 items-center justify-between rounded-xl border px-2.5 text-xs font-semibold",
                            active
                              ? "border-amber-500 bg-amber-500 text-white"
                              : "border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
                          )}
                        >
                          <span className="flex items-center gap-1.5">
                            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{tool.label}</span>
                          </span>
                          <kbd className="rounded bg-black/10 px-1 py-0.5 text-[10px]">
                            {tool.shortcut}
                          </kbd>
                        </Button>
                      );
                    })}
                  </div>

                  <Field className="flex flex-row items-center justify-between gap-3 pt-1">
                    <div className="flex items-center gap-1.5">
                      <Compass className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                      <FieldLabel className="text-xs font-semibold text-slate-700">
                        Perf HUD
                      </FieldLabel>
                    </div>
                    <Switch
                      checked={showPerfHud}
                      onCheckedChange={togglePerfHud}
                    >
                      <SwitchThumb />
                    </Switch>
                  </Field>
                </div>
              )}
            </div>
          </section>

          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Import &amp; Export
              </h3>
              <span className="text-[10px] font-medium text-slate-400">
                VOX · LDraw · GLB · OBJ · Netlist
              </span>
            </div>

            <div className="space-y-2.5 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".zip,.vox,.ldr,.mpd,.glb,.gltf,.bin,.png,.jpg,.jpeg,.webp,.obj,.json"
                className="hidden"
                onChange={(e) => {
                  const files = e.target.files;
                  if (files && files.length > 0) {
                    void handleImportFiles(files);
                  }
                  e.target.value = "";
                }}
              />
              <input
                ref={folderInputRef}
                type="file"
                multiple
                {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
                className="hidden"
                onChange={(e) => {
                  const files = e.target.files;
                  if (files && files.length > 0) {
                    void handleImportFiles(files);
                  }
                  e.target.value = "";
                }}
              />

              <div className="grid grid-cols-5 gap-1.5">
                <Button
                  disabled={importing}
                  onClick={() => fileInputRef.current?.click()}
                  className="col-span-3 flex h-9 items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{importing ? "Importing..." : "Import File(s)"}</span>
                </Button>
                <Button
                  disabled={importing}
                  onClick={() => folderInputRef.current?.click()}
                  className="col-span-2 flex h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Folder</span>
                </Button>
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>Mesh voxel resolution</span>
                <div className="flex gap-1">
                  {[24, 32, 48, 64].map((res) => (
                    <button
                      key={res}
                      type="button"
                      onClick={() => setVoxelResolution(res)}
                      className={cn(
                        "rounded-md px-2 py-0.5 text-[11px] font-semibold transition",
                        voxelResolution === res
                          ? "bg-slate-800 text-white"
                          : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
                      )}
                    >
                      {res}³
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>Smooth 45° slopes</span>
                <Switch
                  checked={smoothSlopes}
                  onCheckedChange={setSmoothSlopes}
                >
                  <SwitchThumb />
                </Switch>
              </div>

              <div className="grid grid-cols-2 gap-1.5 border-t border-slate-200/70 pt-2.5">
                <Button
                  onClick={() => {
                    downloadSceneAsVox(migrateSceneState(sharedState));
                    toast.success("Exported MagicaVoxel .vox");
                  }}
                  className="flex h-8 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>.VOX</span>
                </Button>
                <Button
                  onClick={() => {
                    void downloadSceneAsGlb(migrateSceneState(sharedState))
                      .then(() => toast.success("Exported glTF .glb"))
                      .catch(() => toast.error("Failed to export .glb"));
                  }}
                  className="flex h-8 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>.GLB</span>
                </Button>
                <Button
                  onClick={() => {
                    downloadSceneAsObj(migrateSceneState(sharedState));
                    toast.success("Exported Wavefront .obj");
                  }}
                  className="flex h-8 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>.OBJ</span>
                </Button>
                {policy.reveal.wires && (
                  <Button
                    onClick={() => {
                      downloadSceneAsNetlist(migrateSceneState(sharedState));
                      toast.success("Exported Circuit Netlist .json");
                    }}
                    className="flex h-8 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Netlist</span>
                  </Button>
                )}
              </div>
            </div>
          </section>
        </div>
      </DrawerContent>
    </Drawer>
  );
};
