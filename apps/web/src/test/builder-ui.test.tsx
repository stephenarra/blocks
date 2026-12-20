import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, screen } from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { BuilderDock } from "@/components/layout/BuilderDock";
import { StudioDrawer } from "@/components/layout/StudioDrawer";
import { useLocalState } from "@/stores/editor/useStore";
import { renderWithProviders } from "./helpers/test-utils";

const agent = createAgent();

afterEach(cleanup);

function BuilderHarness({ initialStudioOpen = false }: { initialStudioOpen?: boolean }) {
  const [studioOpen, setStudioOpen] = useState(initialStudioOpen);
  const { symmetry, environment, buildDragStyle, color, proportionPresetId } =
    useLocalState();

  return (
    <div>
      <output data-testid="state-summary">
        {JSON.stringify({
          mirrorX: Boolean(symmetry.x),
          radial4: Boolean(symmetry.radial4),
          environment,
          buildDragStyle,
          color,
          proportionPresetId,
        })}
      </output>
      <BuilderDock
        onOpenStudio={() => setStudioOpen(true)}
        hasActiveAdvancedSettings={Boolean(symmetry.x || symmetry.radial4)}
      />
      <StudioDrawer open={studioOpen} onOpenChange={setStudioOpen} />
    </div>
  );
}

describe("BuilderDock & StudioDrawer (ui-sdk)", () => {
  it("exposes the minimal dock and paints with a swatch and proportion preset", async () => {
    renderWithProviders(<BuilderHarness />);

    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more");
    for (const entry of components) {
      expect(
        entry.label,
        `${entry.component} ${entry.ref} has no accessible name`
      ).toBeTruthy();
    }

    const labels = components.map((entry) => entry.label);
    for (const label of [
      "Set brush color Coral Red",
      "Set brush color Warm Ochre",
      "Piece and proportion",
      "More colors",
      "More tools",
    ]) {
      expect(labels, `${label} is missing from agent snapshot`).toContain(label);
    }

    for (const label of [
      "Primary tool",
      "Parts and kits",
      "Color and material",
      "Rotate shape 90 degrees",
    ]) {
      expect(labels, `${label} should not clutter the dock`).not.toContain(label);
    }

    expect(screen.queryByRole("radio", { name: "Build" })).not.toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "Erase" })).not.toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "Select" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("dock-modifier-dot")).not.toBeInTheDocument();
    expect(screen.getByTestId("builder-dock")).toBeInTheDocument();

    await agent.act({
      steps: [{ ref: "Piece and proportion", action: "press" }],
    });
    for (const label of ["Block", "Slope", "Ball", "Cylinder", "Dome", "Plate"]) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }
    expect(screen.queryByText("More shapes & kits")).not.toBeInTheDocument();
    expect(screen.queryByText("Gadgets")).not.toBeInTheDocument();
    expect(screen.queryByText("Logic")).not.toBeInTheDocument();
    expect(screen.queryByText("Kits")).not.toBeInTheDocument();

    const actResult = await agent.act({
      steps: [
        { ref: "Set brush color Warm Ochre", action: "press" },
        { ref: "Proportion", action: "setValue", args: ["Plate"] },
      ],
    });
    expect(actResult.ok, actResult.error?.message).toBe(true);

    const state = JSON.parse(screen.getByTestId("state-summary").textContent ?? "{}");
    expect(state.color.toLowerCase()).toBe("#c8963e");
    expect(state.proportionPresetId).toBe("plate");
  });

  it("keeps StudioDrawer focused on essential settings", async () => {
    renderWithProviders(<BuilderHarness initialStudioOpen />);

    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more");
    const labels = components.map((entry) => entry.label);
    for (const label of ["Mirror X", "Scene lighting"]) {
      expect(labels, `${label} is missing from StudioDrawer snapshot`).toContain(
        label
      );
    }
    for (const label of [
      "4× Radial",
      "Drag gesture style",
      "Workplane Height (Y)",
      "Postcard Cover View",
      "Canvas Size",
      "Horizon Lock",
      "Toybox Sounds",
      "Experimental Tools",
      "Wire parts",
      "Perf HUD",
    ]) {
      expect(labels, `${label} should not clutter StudioDrawer`).not.toContain(
        label
      );
    }

    const actResult = await agent.act({
      steps: [
        { ref: "Mirror X", action: "toggle" },
        { ref: "Scene lighting", action: "setValue", args: ["Neon Night"] },
      ],
    });
    expect(actResult.ok, actResult.error?.message).toBe(true);

    const state = JSON.parse(screen.getByTestId("state-summary").textContent ?? "{}");
    expect(state.mirrorX).toBe(true);
    expect(state.environment).toBe("night");
    expect(screen.getByTestId("dock-modifier-dot")).toBeInTheDocument();
  });
});
