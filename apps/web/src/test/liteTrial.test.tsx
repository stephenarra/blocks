import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { afterEach, expect, it, vi } from "vitest";
import type { Position } from "@blocks/core";
import type { LiteCanvasProps } from "@/components/lite/LiteCanvas";
import { WorkshopDraftProvider } from "@/components/workshop/WorkshopDrafts";
import { LiteWorkspace } from "@/components/lite/LiteWorkspace";
import type { ProvingSimSnapshot } from "@/simulation/provingGroundSim";

const canvas = vi.hoisted(() => ({ current: null as LiteCanvasProps | null }));
vi.mock("next/router", () => ({ useRouter: () => ({}) }));
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null }) }));
vi.mock("@/utils/api", () => ({
  api: { model: { create: { useMutation: () => ({}) } } },
}));
vi.mock("@/components/lite/LiteCanvas", () => ({
  LiteCanvas: (props: LiteCanvasProps) => {
    canvas.current = props;
    return null;
  },
}));

afterEach(cleanup);

function report(position: Position, status: ProvingSimSnapshot["status"]) {
  act(() => canvas.current?.onSimSnapshot({
    trialId: "canyon_jump",
    elapsed: status === "running" ? 0 : 3,
    durationSec: 12,
    status,
    outcomeReason: status === "failed" ? "Fell into the canyon!" : null,
    contraption: { position, quaternion: [0, 0, 0, 1] },
    rival: null,
    boulder: null,
    wreckingBall: null,
    windmills: [],
    clearedHoopIds: [],
    thrustersFiring: false,
    firingThrusterIds: [],
    debris: [],
    detachments: [],
    landing: null,
    speed: 0,
    coreY: position[1],
    peakImpactG: 0,
    settleProgress: 0,
  }));
}

it("lets an agent review the last route and compares the next finished run", async () => {
  const agent = createAgent();
  render(<LiteWorkspace />, { wrapper: WorkshopDraftProvider });
  fireEvent.click(screen.getByRole("button", { name: /choose course/i }));
  fireEvent.click(screen.getByRole("button", { name: "Canyon Jump" }));
  fireEvent.click(screen.getByRole("button", { name: "GO!" }));
  report([0, 1, 8], "running");
  report([3, 2, -5], "failed");
  expect(canvas.current?.completedRoute).toEqual([[0, 1, 8], [3, 2, -5]]);
  fireEvent.click(screen.getByRole("button", { name: "Tweak Build" }));

  await act(async () => {
    const result = await agent.act({
      steps: [{ ref: "Review Last Route", action: "press" }],
    });
    expect(result.ok, result.error?.message).toBe(true);
  });
  expect(canvas.current?.cameraView).toBe("scout");
  fireEvent.click(screen.getByRole("button", { name: "GO!" }));
  report([0, 1, 8], "running");
  report([1, 2, -7], "failed");
  expect(screen.getByText("Last run 13.0 m")).toBeVisible();
  expect(screen.getByText("Last run 3.0 m")).toBeVisible();
  expect(canvas.current?.previousRoute).toEqual([[0, 1, 8], [3, 2, -5]]);
});

it("exposes the active part key and clears it while Pop is selected", () => {
  render(<LiteWorkspace />, { wrapper: WorkshopDraftProvider });
  const wheel = screen.getByRole("button", { name: "Wheel" });
  const pop = screen.getByRole("button", { name: "Pop" });
  fireEvent.click(wheel);
  expect(wheel).toHaveAttribute("aria-pressed", "true");
  expect(canvas.current?.activePartKind).toBe("wheel");

  fireEvent.click(pop);
  expect(pop).toHaveAttribute("aria-pressed", "true");
  expect(wheel).toHaveAttribute("aria-pressed", "false");
  expect(canvas.current?.removeMode).toBe(true);

  fireEvent.click(wheel);
  expect(wheel).toHaveAttribute("aria-pressed", "true");
  expect(pop).toHaveAttribute("aria-pressed", "false");
  expect(canvas.current?.removeMode).toBe(false);
});
