"use client";

import { useEffect, useRef, useState } from "react";
import {
  Download,
  FolderOpen,
  Moon,
  RotateCcw,
  Sun,
  Sunrise,
  Upload,
  Waves,
  X,
} from "lucide-react";
import {
  dockPolicy,
  getExperienceProfile,
  migrateSceneState,
  type DockPolicy,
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
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { toast } from "@ui-sdk/react/toast";
import { ADVANCED_TOOLS } from "@/components/editor/tools/registry";
import {
  ENVIRONMENT_LIST,
  isEnvironmentPresetId,
  type EnvironmentPresetId,
} from "@/components/editor/environments";
import {
  downloadSceneAsGlb,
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

const ENV_ICONS: Record<EnvironmentPresetId, typeof Sun> = {
  diorama: Sunrise,
  harbor: Waves,
  studio: Sun,
  toybox: Sun,
  night: Moon,
};

const PRECISION_TOOLS = ADVANCED_TOOLS.filter(
  (tool) => tool.id !== WIRE_MODE
);

interface StudioDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  policy?: DockPolicy;
}

export const StudioDrawer = ({
  open,
  onOpenChange,
  policy = dockPolicy(getExperienceProfile("studio")),
}: StudioDrawerProps) => {
  const [importing, setImporting] = useState(false);
  const [voxelResolution, setVoxelResolution] = useState(32);
  const [smoothSlopes, setSmoothSlopes] = useState(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const {
    dispatch,
    setMode,
    toggleSymmetry,
    setEnvironment,
    undo,
    redo,
    recenterCamera,
  } = useActions();
  const { mode, symmetry, environment } = useLocalState();
  const sharedState = useSharedState();
  const { undoStack, redoStack } = useUndoStack();
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const update = () => setIsMobile(window.innerWidth < 768);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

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
              Studio
            </DrawerTitle>
            <DrawerDescription className="text-xs text-slate-500">
              Tools, layers &amp; scene files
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
            <PartInspector embedded showWires={false} />
          )}

          <section className="space-y-3">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Symmetry
            </h3>
            <div className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3">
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
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Scene
            </h3>

            <div className="space-y-3 rounded-2xl border border-slate-100 bg-slate-50/70 p-3">
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-700">
                  Lighting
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
              {PRECISION_TOOLS.map((tool) => {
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

          <section className="space-y-2.5 pb-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Import &amp; Export
              </h3>
              <span className="text-[10px] font-medium text-slate-400">
                VOX · GLB · OBJ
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

              <div className="grid grid-cols-3 gap-1.5 border-t border-slate-200/70 pt-2.5">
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
              </div>
            </div>
          </section>
        </div>
      </DrawerContent>
    </Drawer>
  );
};
