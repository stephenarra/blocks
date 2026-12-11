import { act, cleanup, render, screen } from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { DEFAULT_GAME_MODE_ID, GUIDE_RUNNER_MODE_ID } from "@blocks/core";
import { afterEach, expect, it, vi } from "vitest";
import PlayWorkspace from "@/components/play/PlayWorkspace";

vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/components/party/PartyBar", () => ({ default: () => null }));
vi.mock("@/lib/gameClient", () => ({
  GameClient: class {
    destroy() {}
  },
}));

afterEach(cleanup);

it("exposes the anchored placement toggle by name", async () => {
  const agent = createAgent();
  render(<PlayWorkspace code="TEST" initialMode={DEFAULT_GAME_MODE_ID} />);
  const control = screen.getByRole("button", { name: "Anchored placement" });
  expect(control).toHaveAttribute("aria-pressed", "false");
  await act(async () => {
    const result = await agent.act({
      steps: [{ ref: "Anchored placement", action: "press" }],
    });
    expect(result.ok, result.error?.message).toBe(true);
  });
  expect(control).toHaveAttribute("aria-pressed", "true");
});

it("shows guide instructions and replaces building controls in co-op", () => {
  render(<PlayWorkspace code="TEST" initialMode={GUIDE_RUNNER_MODE_ID} />);
  expect(screen.getByText(/Tap a landing to mark it/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Anchored placement" })).toBeNull();
});
