import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { afterEach, expect, it, vi } from "vitest";
import type { LiteCanvasProps } from "@/components/lite/LiteCanvas";
import type { RocketCanvasProps } from "@/components/shipyard/ShipyardCanvas";
import WorkshopPage from "@/pages/workshop";

const state = vi.hoisted(() => ({
  route: "/workshop",
  trials: null as LiteCanvasProps | null,
  rocket: null as RocketCanvasProps | null,
}));

vi.mock("next/router", () => ({
  useRouter: () => ({
    isReady: true,
    query: Object.fromEntries(new URL(state.route, "https://blocks.test").searchParams),
  }),
}));
vi.mock("next/link", () => ({
  default: ({ href, shallow: _shallow, ...props }: React.ComponentProps<"a"> & { shallow?: boolean }) =>
    <a href={href} {...props} />,
}));
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null }) }));
vi.mock("@/utils/api", () => ({
  api: { model: { create: { useMutation: () => ({}) } } },
}));
vi.mock("@/components/viewer/PlayablePostcard", () => ({
  PENDING_ARENA_SHIP_KEY: "test:arena-ship",
}));
vi.mock("@/components/lite/LiteCanvas", () => ({
  LiteCanvas: (props: LiteCanvasProps) => {
    state.trials = props;
    return <div data-testid="trial-canvas" />;
  },
}));
vi.mock("@/components/shipyard/ShipyardCanvas", () => ({
  ShipyardCanvas: () => <div data-testid="shipyard-canvas" />,
  RocketCanvas: (props: RocketCanvasProps) => {
    state.rocket = props;
    return <div data-testid="rocket-canvas" />;
  },
}));

afterEach(() => {
  cleanup();
  state.route = "/workshop";
});

it("opens the old Spaceflight selection in the course picker", async () => {
  state.route = "/workshop?mode=spaceflight";
  render(<WorkshopPage />);
  await screen.findByTestId("trial-canvas", {}, { timeout: 4000 });
  expect(screen.getByRole("button", { name: "Choose course: Spaceflight" })).toBeVisible();
  expect(state.trials!.spaceflight).toBe(true);
  expect(screen.queryByRole("link", { name: "Spaceflight" })).toBeNull();
});

it("switches untouched builds between the ground starter and the rocket starter", async () => {
  render(<WorkshopPage />);
  await screen.findByTestId("trial-canvas", {}, { timeout: 4000 });
  expect(Object.values(state.trials!.parts).some(({ kind }) => kind === "wheel")).toBe(true);

  fireEvent.click(screen.getByRole("button", { name: /choose course/i }));
  fireEvent.click(screen.getByRole("button", { name: "Spaceflight" }));
  const rocket = Object.values(state.trials!.parts).map(({ kind }) => kind);
  expect(rocket).toContain("thruster");
  expect(rocket).toContain("wing");
  expect(rocket).not.toContain("wheel");

  fireEvent.click(screen.getByRole("button", { name: /choose course/i }));
  fireEvent.click(screen.getByRole("button", { name: /battlebots arena/i }));
  expect(Object.values(state.trials!.parts).some(({ kind }) => kind === "wheel")).toBe(true);
});

it("keeps the dedicated Shipyard builder available by direct link", async () => {
  state.route = "/workshop?mode=shipyard";
  render(<WorkshopPage />);
  await screen.findByTestId("shipyard-canvas", {}, { timeout: 4000 });
  expect(screen.getByRole("button", { name: "LAUNCH" })).toBeVisible();
});

it("launches the edited Trials build in Rocket Run and returns it for a physics trial", async () => {
  const agent = createAgent();
  render(<WorkshopPage />);
  await screen.findByTestId("trial-canvas", {}, { timeout: 4000 });
  const starter = state.trials!.parts;
  const partId = Object.keys(starter).find((id) => starter[id]!.kind !== "cockpit")!;
  act(() => state.trials!.onRemovePart(partId));
  const draft = state.trials!.parts;
  expect(draft[partId]).toBeUndefined();

  fireEvent.click(screen.getByRole("button", { name: /choose course/i }));
  await act(async () => {
    const result = await agent.act({ steps: [{ ref: "Spaceflight", action: "press" }] });
    expect(result.ok, result.error?.message).toBe(true);
  });
  expect(screen.getByRole("button", { name: "Choose course: Spaceflight" })).toBeVisible();
  expect(state.trials!.parts).toStrictEqual(draft);
  expect(state.trials!.spaceflight).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Launch" }));
  await screen.findByTestId("rocket-canvas", {}, { timeout: 4000 });
  expect(screen.queryByTestId("trial-canvas")).toBeNull();
  expect(state.rocket!.parts).toStrictEqual(draft);
  expect(state.rocket!.attachment).toBe("faces");

  fireEvent.keyDown(window, { code: "Escape" });
  await screen.findByTestId("trial-canvas", {}, { timeout: 4000 });
  expect(screen.queryByTestId("rocket-canvas")).toBeNull();
  expect(state.trials!.parts).toStrictEqual(draft);
  fireEvent.click(screen.getByRole("button", { name: /choose course/i }));
  fireEvent.click(screen.getByRole("button", { name: /battlebots arena/i }));
  fireEvent.click(screen.getByRole("button", { name: "GO!" }));
  expect(state.trials!.phase).toBe("run");
  expect(state.trials!.spaceflight).toBe(false);
  expect(state.trials!.parts).toStrictEqual(draft);
});
