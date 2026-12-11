import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import {
  CONTRAPTION_ARENA_MODE_ID,
  LIVE_SANDBOX_MODE_ID,
  PARTY_HUB_MODE_ID,
} from "@blocks/core";
import { afterEach, expect, it, vi } from "vitest";
import PartyBar, { type PartyBarProps } from "@/components/party/PartyBar";
import PartyLobby from "@/components/party/PartyLobby";

afterEach(cleanup);

const bar: PartyBarProps = {
  code: "ABCD",
  members: [],
  selfId: null,
  activeModeId: PARTY_HUB_MODE_ID,
  connection: "solo",
  rttMs: null,
  onSwitchGame: vi.fn(),
};

it("uses the lobby as the single game picker when there is no active game", () => {
  render(<PartyLobby bar={bar} onPickGame={bar.onSwitchGame} />);

  expect(
    screen.getByRole("heading", { name: "Choose what to play" })
  ).toBeVisible();
  expect(screen.getByRole("button", { name: /Build & Battle/ })).toBeVisible();
  expect(screen.queryByRole("button", { name: /Switch game/ })).toBeNull();
  expect(screen.getAllByRole("link")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: /Live Sandbox/ }));
  expect(bar.onSwitchGame).toHaveBeenCalledWith(LIVE_SANDBOX_MODE_ID);
});

it("lets an agent open the active game menu and return to the lobby", async () => {
  const agent = createAgent();
  const onSwitchGame = vi.fn();
  render(
    <PartyBar
      {...bar}
      activeModeId={CONTRAPTION_ARENA_MODE_ID}
      onSwitchGame={onSwitchGame}
    />
  );

  const label = "Switch game: Build & Battle";
  expect(agent.snapshot().some((entry) => entry.label === label)).toBe(true);

  await act(async () => {
    const result = await agent.act({
      steps: [{ ref: label, action: "open" }],
    });
    expect(result.ok, result.error?.message).toBe(true);
  });

  expect(screen.queryByRole("menuitem", { name: "Build & Battle" })).toBeNull();
  await act(async () => {
    const result = await agent.act({
      steps: [{ ref: "All games", action: "press" }],
    });
    expect(result.ok, result.error?.message).toBe(true);
  });
  expect(onSwitchGame).toHaveBeenCalledWith(PARTY_HUB_MODE_ID);
});
