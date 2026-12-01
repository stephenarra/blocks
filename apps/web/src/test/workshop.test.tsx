import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { LiteCanvasProps } from "@/components/lite/LiteCanvas";
import type { RocketCanvasProps, ShipyardCanvasProps } from "@/components/shipyard/ShipyardCanvas";
import WorkshopPage from "@/pages/workshop";

const state = vi.hoisted(() => ({
  route: "/workshop",
  trials: null as LiteCanvasProps | null,
  shipyard: null as ShipyardCanvasProps | null,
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
  ShipyardCanvas: (props: ShipyardCanvasProps) => {
    state.shipyard = props;
    return <div data-testid="shipyard-canvas" />;
  },
  RocketCanvas: (props: RocketCanvasProps) => {
    state.rocket = props;
    return <div data-testid="rocket-canvas" />;
  },
}));

afterEach(() => {
  cleanup();
  state.route = "/workshop";
});

function WorkshopHarness() {
  const [, setRoute] = useState(state.route);
  return (
    <div onClick={(event) => {
      const href = (event.target as Element).closest("a")?.getAttribute("href");
      if (href?.startsWith("/workshop")) {
        event.preventDefault();
        state.route = href;
        setRoute(href);
      }
    }}>
      <WorkshopPage />
    </div>
  );
}

it("switches modes through the workshop navigation and keeps both drafts", async () => {
  const agent = createAgent();
  render(<WorkshopHarness />);
  await screen.findByTestId("trial-canvas");
  expect(screen.getByRole("link", { name: "Trials" })).toHaveAttribute("aria-current", "page");

  fireEvent.click(screen.getByRole("button", { name: /choose course/i }));
  fireEvent.click(screen.getByRole("button", { name: "Canyon Jump" }));
  fireEvent.click(screen.getByTitle("Clear to Core only"));
  expect(Object.keys(state.trials!.parts)).toHaveLength(1);

  await act(async () => {
    const result = await agent.act({ steps: [{ ref: "Spaceflight", action: "press" }] });
    expect(result.ok, result.error?.message).toBe(true);
  });
  await screen.findByTestId("shipyard-canvas");
  expect(screen.queryByTestId("trial-canvas")).toBeNull();
  expect(state.route).toBe("/workshop?mode=spaceflight");
  expect(screen.getByRole("link", { name: "Spaceflight" })).toHaveAttribute("aria-current", "page");

  const ship = state.shipyard!.parts;
  const removableId = Object.keys(ship).find((id) => ship[id]!.kind !== "cockpit")!;
  act(() => state.shipyard!.onRemovePart(removableId));
  expect(state.shipyard!.parts[removableId]).toBeUndefined();

  fireEvent.click(screen.getByRole("link", { name: "Trials" }));
  await screen.findByTestId("trial-canvas");
  expect(screen.queryByTestId("shipyard-canvas")).toBeNull();
  expect(state.trials?.trialId).toBe("canyon_jump");
  expect(Object.keys(state.trials!.parts)).toHaveLength(1);

  fireEvent.click(screen.getByRole("link", { name: "Spaceflight" }));
  await screen.findByTestId("shipyard-canvas");
  expect(state.shipyard!.parts[removableId]).toBeUndefined();
});


it("launches the edited Trials build in Rocket Run and returns it for a physics trial", async () => {
  const agent = createAgent();
  render(<WorkshopHarness />);
  await screen.findByTestId("trial-canvas");
  const starter = state.trials!.parts;
  const partId = Object.keys(starter).find((id) => starter[id]!.kind !== "cockpit")!;
  act(() => state.trials!.onRemovePart(partId));
  const draft = state.trials!.parts;
  expect(draft[partId]).toBeUndefined();

  await act(async () => {
    const result = await agent.act({ steps: [{ ref: "Rocket Run", action: "press" }] });
    expect(result.ok, result.error?.message).toBe(true);
  });
  await screen.findByTestId("rocket-canvas");
  expect(screen.queryByTestId("trial-canvas")).toBeNull();
  expect(state.rocket!.parts).toBe(draft);
  expect(state.rocket!.attachment).toBe("faces");

  fireEvent.keyDown(window, { code: "Escape" });
  await screen.findByTestId("trial-canvas");
  expect(screen.queryByTestId("rocket-canvas")).toBeNull();
  expect(state.trials!.parts).toBe(draft);
  fireEvent.click(screen.getByRole("button", { name: "GO!" }));
  expect(state.trials!.phase).toBe("run");
  expect(state.trials!.parts).toBe(draft);
});
