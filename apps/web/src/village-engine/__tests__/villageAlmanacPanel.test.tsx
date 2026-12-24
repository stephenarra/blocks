import type { VillageAlmanacEntry } from "@blocks/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { VillageAlmanacPanel } from "../VillageAlmanacPanel";

afterEach(cleanup);

function makeEntry(index: number): VillageAlmanacEntry {
  return {
    tick: index * 10,
    kind: "upgrade",
    targetId: `site-${index}`,
    summary: `Entry ${index}`,
  };
}

describe("VillageAlmanacPanel", () => {
  it("starts collapsed and toggles open to show the empty state", () => {
    render(<VillageAlmanacPanel entries={[]} />);

    const toggle = screen.getByRole("button", { name: /Living Almanac/i });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("No chronicle entries yet.")).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("No chronicle entries yet.")).toBeTruthy();
  });

  it("renders newest entries first and caps visible entries at 50", () => {
    const entries = Array.from({ length: 60 }, (_, i) => makeEntry(i + 1));
    render(<VillageAlmanacPanel entries={entries} defaultOpen />);

    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(50);
    expect(items[0]?.textContent).toContain("Entry 60");
    expect(items[49]?.textContent).toContain("Entry 11");
    expect(screen.queryByText("Entry 10")).toBeNull();
  });

  it("shows and invokes the optional upgrade button when provided", () => {
    const onUpgrade = vi.fn();
    render(
      <VillageAlmanacPanel
        entries={[]}
        defaultOpen
        onUpgradeSelectedSite={onUpgrade}
        selectedSiteLabel="Harbor Mill"
      />
    );

    const button = screen.getByRole("button", { name: "Upgrade Harbor Mill" });
    fireEvent.click(button);
    expect(onUpgrade).toHaveBeenCalledTimes(1);
  });

  it("does not render an upgrade button when callback is omitted", () => {
    render(<VillageAlmanacPanel entries={[makeEntry(1)]} defaultOpen />);

    expect(screen.queryByRole("button", { name: /Upgrade/i })).toBeNull();
  });
});
