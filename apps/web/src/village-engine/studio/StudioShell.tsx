"use client";

import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";

import type {
  CritterAccessoryKind,
  CritterAnimState,
  CritterPropKind,
} from "../critters/critterContract";
import type { BuildingLifecycleState } from "../stateParts";
import type { HeroStudioApi } from "./studio";
import type { StudioAssetId } from "./studioAssets";
import type { VillageHousingTier } from "../buildingRegistry";
import type { VillageTradeTier } from "../placements";
import type {
  StudioProceduralQueryParams,
  StudioWorkshopQueryParams,
} from "./studioParams";
import type { CrateExerciseStatus } from "./studioCrateExercise";
import { buttonStyle, VillagePaperOverlay } from "../villageChrome";

const DEFAULT_STUDIO_ASSET: StudioAssetId = "cottage";

const STUDIO_FONT =
  "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif";

interface StudioCatalogEntry {
  id: StudioAssetId;
  label: string;
  kind: "building" | "critter";
  variation: boolean;
  housingTiers: boolean;
  tradeTiers: boolean;
}

const StudioWorkshopPanel = lazy(() =>
  import("./StudioWorkshopPanel").then((module) => ({
    default: module.StudioWorkshopPanel,
  }))
);

const STUDIO_STATES: ReadonlyArray<{
  id: BuildingLifecycleState;
  label: string;
}> = [
  { id: "complete", label: "Complete" },
  { id: "building", label: "Building" },
  { id: "ruined", label: "Ruined" },
  { id: "burning", label: "Burning" },
];

const STUDIO_ANIMS: ReadonlyArray<{
  id: CritterAnimState;
  label: string;
}> = [
  { id: "idle", label: "Idle" },
  { id: "walk", label: "Walk" },
  { id: "carry", label: "Carry" },
  { id: "chat", label: "Chat" },
  { id: "celebrate", label: "Celebrate" },
  { id: "harvest", label: "Harvest" },
];

const STUDIO_PROPS: ReadonlyArray<{
  id: CritterPropKind;
  label: string;
}> = [
  { id: "basket", label: "Basket" },
  { id: "lantern", label: "Lantern" },
  { id: "timber", label: "Timber" },
  { id: "none", label: "None" },
];

const STUDIO_HOUSING_TIERS: ReadonlyArray<{
  id: VillageHousingTier;
  label: string;
}> = [
  { id: "cottage", label: "Cottage" },
  { id: "lodge", label: "Lodge" },
  { id: "inn", label: "Inn" },
];

const STUDIO_TRADE_TIERS: ReadonlyArray<{
  id: VillageTradeTier;
  label: string;
}> = [
  { id: 1, label: "Clay Oven" },
  { id: 2, label: "Bakehouse" },
  { id: 3, label: "Grand Bakery" },
];

const STUDIO_TRADE_TIERS_BY_ASSET: Readonly<
  Record<
    string,
    ReadonlyArray<{
      id: VillageTradeTier;
      label: string;
    }>
  >
> = {
  workshop: [
    { id: 1, label: "Bench / Sawhorse" },
    { id: 2, label: "Carpenter Bay" },
    { id: 3, label: "Blacksmith Forge" },
  ],
  boathouse: [
    { id: 1, label: "Slipway / Mooring" },
    { id: 2, label: "Boat Shed" },
    { id: 3, label: "Shipyard" },
  ],
  mill: [
    { id: 1, label: "Stilt Granary" },
    { id: 2, label: "Watermill" },
    { id: 3, label: "Great Mill" },
  ],
  tower: [
    { id: 1, label: "Watch Post" },
    { id: 2, label: "Watchtower" },
    { id: 3, label: "Lighthouse" },
  ],
  smokehouse: [
    { id: 1, label: "Drying Rack" },
    { id: 2, label: "Smoke Shed" },
    { id: 3, label: "Smokehouse Tower" },
  ],
  kiln: [
    { id: 1, label: "Firing Pit" },
    { id: 2, label: "Brick Kiln" },
    { id: 3, label: "Bottle Kiln" },
  ],
  chapel: [
    { id: 1, label: "Roadside Shrine" },
    { id: 2, label: "Stone Chapel" },
    { id: 3, label: "Bell Chapel" },
  ],
  market: [
    { id: 1, label: "Market Cart" },
    { id: 2, label: "Market Stall" },
    { id: 3, label: "Market Hall" },
  ],
  windmill: [
    { id: 1, label: "Post Mill" },
    { id: 2, label: "Tower Mill" },
    { id: 3, label: "Grand Windmill" },
  ],
};

const STUDIO_ACCESSORIES: ReadonlyArray<{
  id: CritterAccessoryKind;
  label: string;
}> = [
  { id: "sunhat", label: "Sunhat" },
  { id: "spectacles", label: "Spectacles" },
  { id: "satchel", label: "Satchel" },
  { id: "none", label: "None" },
];

export interface StudioShellProps {
  /** Raw URL search string containing `?studio=<id>`. */
  search: string;
  /** Called when the Studio query resolves to no registered asset. */
  onExit: () => void;
}

const studioPanelStyle: React.CSSProperties = {
  position: "absolute",
  top: 16,
  left: 16,
  zIndex: 10,
  width: "min(100vw - 32px, 292px)",
  maxHeight: "calc(100dvh - 32px)",
  overflowY: "auto",
  display: "flex",
  flexDirection: "column",
  gap: 14,
  padding: "16px 16px 18px",
  borderRadius: 18,
  border: "1px solid rgba(122, 96, 64, 0.22)",
  background: "rgba(248, 241, 224, 0.94)",
  boxShadow: "0 4px 28px rgba(84, 62, 38, 0.16)",
  backdropFilter: "blur(10px)",
  WebkitBackdropFilter: "blur(10px)",
  color: "#503b2d",
  fontFamily: STUDIO_FONT,
  fontSize: 13,
  WebkitOverflowScrolling: "touch",
};

const studioSelectStyle: React.CSSProperties = {
  width: "100%",
  minHeight: 44,
  padding: "10px 36px 10px 12px",
  borderRadius: 12,
  border: "1px solid rgba(122, 96, 64, 0.28)",
  background: "rgba(255, 252, 244, 0.98)",
  color: "#5b4630",
  fontFamily: STUDIO_FONT,
  fontSize: 14,
  letterSpacing: "0.01em",
  cursor: "pointer",
  appearance: "none",
  backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'><path fill='%235b4630' d='M1 1.5 6 6.5 11 1.5'/></svg>"
  )}")`,
  backgroundRepeat: "no-repeat",
  backgroundPosition: "right 14px center",
};

const studioSectionStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 8,
};

const studioFieldLabelStyle: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  letterSpacing: "0.06em",
  textTransform: "uppercase",
  color: "rgba(80, 59, 45, 0.72)",
};

const studioDividerStyle: React.CSSProperties = {
  height: 1,
  margin: "2px 0",
  background: "rgba(122, 96, 64, 0.16)",
  border: "none",
};

const studioSegmentRowStyle: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 4,
  padding: 3,
  borderRadius: 12,
  border: "1px solid rgba(122, 96, 64, 0.18)",
  background: "rgba(255, 252, 244, 0.65)",
};

const studioSegmentStyle = (active: boolean): React.CSSProperties => ({
  flex: "1 1 auto",
  minWidth: 52,
  minHeight: 36,
  padding: "0 8px",
  borderRadius: 9,
  border: "none",
  background: active
    ? "linear-gradient(180deg, #b9724c, #98593a)"
    : "transparent",
  color: active ? "#fbf4e4" : "#5b4630",
  fontFamily: STUDIO_FONT,
  fontSize: 12,
  letterSpacing: "0.02em",
  cursor: "pointer",
  boxShadow: active
    ? "0 1px 6px rgba(90, 54, 32, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.14)"
    : "none",
  transition: "background 140ms ease, color 140ms ease",
  touchAction: "manipulation",
});

const studioRangeStyle: React.CSSProperties = {
  width: "100%",
  accentColor: "#b9724c",
};

function StudioFieldLabel({ children }: { children: React.ReactNode }) {
  return <span style={studioFieldLabelStyle}>{children}</span>;
}

function StudioSection({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <section style={studioSectionStyle} aria-label={label}>
      <StudioFieldLabel>{label}</StudioFieldLabel>
      {children}
    </section>
  );
}

function StudioSegmented<T extends string | number>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: ReadonlyArray<{ id: T; label: string }>;
  value: T;
  onChange: (id: T) => void;
  ariaLabel: string;
}) {
  return (
    <div role="group" aria-label={ariaLabel} style={studioSegmentRowStyle}>
      {options.map((option) => {
        const active = value === option.id;
        return (
          <button
            key={option.id}
            type="button"
            onClick={() => onChange(option.id)}
            aria-pressed={active}
            style={studioSegmentStyle(active)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Optional close-up Hero Studio workbench, loaded lazily only for
 * `/village?studio=<id>` URLs so the live village path never pulls in Studio.
 */
export default function StudioShell({ search, onExit }: StudioShellProps) {
  const studioContainerRef = useRef<HTMLDivElement | null>(null);
  const studioApiRef = useRef<HeroStudioApi | null>(null);
  const [studioAsset, setStudioAsset] = useState<StudioAssetId | null>(null);
  const [studioCatalog, setStudioCatalog] = useState<
    readonly StudioCatalogEntry[]
  >([]);
  const [studioDusk, setStudioDusk] = useState(false);
  const [studioState, setStudioState] =
    useState<BuildingLifecycleState>("complete");
  const [studioAnim, setStudioAnim] = useState<CritterAnimState>("idle");
  const [studioProp, setStudioProp] = useState<CritterPropKind>("basket");
  const [workshop, setWorkshop] =
    useState<StudioWorkshopQueryParams | null>(null);
  const [crateExercise, setCrateExercise] =
    useState<CrateExerciseStatus | null>(null);
  const [studioAccessory, setStudioAccessory] =
    useState<CritterAccessoryKind>("none");
  const [procedural, setProcedural] = useState<StudioProceduralQueryParams>({
    seed: 42,
    palette: 0,
    tier: "cottage",
    tradeTier: 2,
  });

  useEffect(() => {
    const container = studioContainerRef.current;
    if (!container) return;
    let cancelled = false;
    let studio: HeroStudioApi | null = null;
    const mount = async (): Promise<void> => {
      const [studioModule, paramsModule] = await Promise.all([
        import("./studio"),
        import("./studioParams"),
      ]);
      if (cancelled) return;
      const parsed = paramsModule.parseStudioParams(search);
      if (parsed.studio === null) {
        onExit();
        return;
      }
      const parsedWorkshop = paramsModule.parseStudioWorkshopParams(search);
      const mounted = studioModule.mountHeroStudio(container, parsed.studio);
      studio = mounted;
      mounted.setDusk(parsed.dusk);
      mounted.setState(parsed.state);
      mounted.setAnim(parsed.anim);
      mounted.setProp(parsed.prop);
      mounted.setAccessory(parsed.accessory);
      mounted.setCrateExerciseListener((next) => {
        if (!cancelled) setCrateExercise(next);
      });
      studioApiRef.current = mounted;
      setStudioAsset(parsed.studio);
      setStudioDusk(parsed.dusk);
      setStudioState(parsed.state);
      setStudioAnim(parsed.anim);
      setStudioProp(parsed.prop);
      setStudioAccessory(parsed.accessory);
      setProcedural(parsed.procedural);
      mounted.setProcedural(parsed.procedural);
      setStudioCatalog(
        studioModule.STUDIO_ASSET_LIST.map(
          ({ id, label, kind, variation, housingTiers, tradeTiers }) => ({
            id,
            label,
            kind,
            variation,
            housingTiers,
            tradeTiers,
          })
        )
      );
      setWorkshop(parsedWorkshop);
      setCrateExercise(mounted.getCrateExerciseState());
    };
    void mount();
    return () => {
      cancelled = true;
      if (!studio) return;
      studio.setCrateExerciseListener(null);
      if (studioApiRef.current === studio) studioApiRef.current = null;
      studio.dispose();
    };
  }, [onExit, search]);

  const toggleHeroStudioDusk = (): void => {
    const next = !studioDusk;
    setStudioDusk(next);
    studioApiRef.current?.setDusk(next);
  };
  const selectStudioAsset = (id: StudioAssetId): void => {
    setStudioAsset(id);
    studioApiRef.current?.setAsset(id);
  };
  const selectStudioState = (next: BuildingLifecycleState): void => {
    setStudioState(next);
    studioApiRef.current?.setState(next);
  };
  const selectStudioAnim = (next: CritterAnimState): void => {
    setStudioAnim(next);
    studioApiRef.current?.setAnim(next);
  };
  const selectStudioProp = (next: CritterPropKind): void => {
    setStudioProp(next);
    studioApiRef.current?.setProp(next);
  };
  const selectStudioAccessory = (next: CritterAccessoryKind): void => {
    setStudioAccessory(next);
    studioApiRef.current?.setAccessory(next);
  };
  const toggleCrateExercise = (active: boolean): void => {
    studioApiRef.current?.setCrateExercise(
      active ? { active: true } : { active: false }
    );
  };
  const replayCrateExercise = (): void => {
    studioApiRef.current?.setCrateExercise({ active: true, replay: true });
  };
  const setCrateExerciseTime = (time: number): void => {
    studioApiRef.current?.setCrateExercise({ active: true, time });
  };

  const activeStudioAssetId = studioAsset ?? DEFAULT_STUDIO_ASSET;
  const activeStudioAsset = studioCatalog.find(
    (asset) => asset.id === activeStudioAssetId
  );
  const studioLabel = activeStudioAsset?.label ?? "Hero";
  const isStudioCritter = activeStudioAsset?.kind === "critter";
  const showVariation = activeStudioAsset?.variation === true;
  const showHousingTier = activeStudioAsset?.housingTiers === true;
  const showTradeTier = activeStudioAsset?.tradeTiers === true;

  const catalogGroups = useMemo(() => {
    const buildings = studioCatalog.filter((entry) => entry.kind === "building");
    const critters = studioCatalog.filter((entry) => entry.kind === "critter");
    return { buildings, critters };
  }, [studioCatalog]);

  const patchProcedural = (
    patch: Partial<StudioProceduralQueryParams>
  ): void => {
    setProcedural((prev) => {
      const next = { ...prev, ...patch };
      studioApiRef.current?.setProcedural(next);
      return next;
    });
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        overflow: "hidden",
        background: studioDusk ? "#2c2732" : "#f4ecdc",
        transition: "background 600ms ease",
      }}
    >
      <div
        ref={studioContainerRef}
        aria-label={`${studioLabel} Studio`}
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 0,
        }}
      />

      <VillagePaperOverlay dusk={studioDusk} />

      <aside style={studioPanelStyle} aria-label="Hero Studio controls">
        <header
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
          }}
        >
          <div>
            <div
              style={{
                fontSize: 17,
                fontWeight: 600,
                letterSpacing: "0.02em",
                color: "#4a3829",
                lineHeight: 1.2,
              }}
            >
              Hero Studio
            </div>
            <div
              style={{
                marginTop: 2,
                fontSize: 12,
                color: "rgba(80, 59, 45, 0.65)",
              }}
            >
              Close-up craft inspection
            </div>
          </div>
          <button
            type="button"
            style={{
              ...buttonStyle(),
              flexShrink: 0,
              minWidth: 72,
              padding: "0 14px",
              fontSize: 13,
            }}
            onClick={toggleHeroStudioDusk}
            aria-pressed={studioDusk}
            aria-label={studioDusk ? "Switch to day lighting" : "Switch to dusk lighting"}
          >
            {studioDusk ? "Day" : "Dusk"}
          </button>
        </header>

        {studioCatalog.length > 0 && (
          <StudioSection label="Asset">
            <label style={{ display: "block" }}>
              <select
                style={studioSelectStyle}
                value={activeStudioAssetId}
                onChange={(event) =>
                  selectStudioAsset(event.target.value as StudioAssetId)
                }
                aria-label="Select building or character"
              >
                {catalogGroups.buildings.length > 0 && (
                  <optgroup label="Buildings">
                    {catalogGroups.buildings.map((asset) => (
                      <option key={asset.id} value={asset.id}>
                        {asset.label}
                      </option>
                    ))}
                  </optgroup>
                )}
                {catalogGroups.critters.length > 0 && (
                  <optgroup label="Characters">
                    {catalogGroups.critters.map((asset) => (
                      <option key={asset.id} value={asset.id}>
                        {asset.label}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </label>
          </StudioSection>
        )}

        {isStudioCritter ? (
          <>
            <hr style={studioDividerStyle} />
            <StudioSection label="Animation">
              <StudioSegmented
                options={STUDIO_ANIMS}
                value={studioAnim}
                onChange={selectStudioAnim}
                ariaLabel="Critter animation"
              />
            </StudioSection>
            <StudioSection label="Prop">
              <StudioSegmented
                options={STUDIO_PROPS}
                value={studioProp}
                onChange={selectStudioProp}
                ariaLabel="Critter prop"
              />
            </StudioSection>
            <StudioSection label="Accessory">
              <StudioSegmented
                options={STUDIO_ACCESSORIES}
                value={studioAccessory}
                onChange={selectStudioAccessory}
                ariaLabel="Critter accessory"
              />
            </StudioSection>
          </>
        ) : (
          <>
            <hr style={studioDividerStyle} />
            <StudioSection label="Lifecycle">
              <StudioSegmented
                options={STUDIO_STATES}
                value={studioState}
                onChange={selectStudioState}
                ariaLabel="Building lifecycle state"
              />
            </StudioSection>
            {showVariation && (
              <>
                <hr style={studioDividerStyle} />
                <StudioSection label="Variation">
                  <label
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 6,
                    }}
                  >
                    <span
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: 12,
                        color: "#5b4630",
                      }}
                    >
                      Seed
                      <span style={{ fontVariantNumeric: "tabular-nums" }}>
                        {procedural.seed}
                      </span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={99}
                      value={procedural.seed}
                      onChange={(event) =>
                        patchProcedural({ seed: Number(event.target.value) })
                      }
                      style={studioRangeStyle}
                      aria-label="Variation seed"
                    />
                  </label>
                  <label
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 6,
                    }}
                  >
                    <span
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: 12,
                        color: "#5b4630",
                      }}
                    >
                      Roof palette
                      <span style={{ fontVariantNumeric: "tabular-nums" }}>
                        {procedural.palette}
                      </span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={5}
                      value={procedural.palette}
                      onChange={(event) =>
                        patchProcedural({ palette: Number(event.target.value) })
                      }
                      style={studioRangeStyle}
                      aria-label="Roof palette index"
                    />
                  </label>
                  {showHousingTier && (
                    <StudioSegmented
                      options={STUDIO_HOUSING_TIERS}
                      value={procedural.tier}
                      onChange={(tier) => patchProcedural({ tier })}
                      ariaLabel="Housing tier"
                    />
                  )}
                  {showTradeTier && (
                    <StudioSegmented
                      options={
                        STUDIO_TRADE_TIERS_BY_ASSET[
                          activeStudioAsset?.id ?? ""
                        ] ??
                        STUDIO_TRADE_TIERS
                      }
                      value={procedural.tradeTier}
                      onChange={(tradeTier) => patchProcedural({ tradeTier })}
                      ariaLabel="Trade tier"
                    />
                  )}
                  <button
                    type="button"
                    style={{
                      ...buttonStyle(),
                      width: "100%",
                      marginTop: 2,
                      fontSize: 13,
                    }}
                    onClick={() =>
                      patchProcedural({
                        seed: Math.floor(Math.random() * 100),
                        palette: Math.floor(Math.random() * 6),
                      })
                    }
                  >
                    Randomize
                  </button>
                </StudioSection>
              </>
            )}
          </>
        )}
      </aside>

      {isStudioCritter && workshop && crateExercise && (
        <details
          style={{
            position: "absolute",
            bottom: 16,
            left: 16,
            zIndex: 12,
            width: "min(100vw - 32px, 292px)",
            maxHeight: "42dvh",
            overflowY: "auto",
            borderRadius: 18,
            border: "1px solid rgba(122, 96, 64, 0.22)",
            background: "rgba(248, 241, 224, 0.96)",
            boxShadow: "0 4px 24px rgba(84, 62, 38, 0.14)",
            color: "#503b2d",
            fontFamily: STUDIO_FONT,
            fontSize: 13,
          }}
        >
          <summary
            style={{
              cursor: "pointer",
              padding: "12px 16px",
              fontWeight: 600,
              listStylePosition: "outside",
            }}
          >
            Animation workshop
          </summary>
          <Suspense fallback={null}>
            <StudioWorkshopPanel
              controls={workshop.controls}
              gesture={workshop.gesture}
              onChange={(patch) => {
                studioApiRef.current?.setWorkshop(patch);
                setWorkshop((prev) =>
                  prev
                    ? { ...prev, controls: { ...prev.controls, ...patch } }
                    : prev
                );
              }}
              onGesture={(gesture) => {
                studioApiRef.current?.setGesture(gesture);
                setWorkshop((prev) => (prev ? { ...prev, gesture } : prev));
              }}
              crateExercise={crateExercise}
              onCrateExercise={toggleCrateExercise}
              onCrateReplay={replayCrateExercise}
              onCrateTime={setCrateExerciseTime}
            />
          </Suspense>
        </details>
      )}
    </div>
  );
}