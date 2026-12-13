import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import { act, cleanup, screen } from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { StoryViewButton } from "@/components/village/StoryViewButton";
import { renderWithProviders } from "./helpers/test-utils";

afterEach(cleanup);

function Reader() {
  const [active, setActive] = useState(false);
  return <StoryViewButton active={active} onClick={() => setActive(!active)} />;
}

it("offers an accessible way into and out of the story camera", async () => {
  renderWithProviders(<Reader />);
  const agent = createAgent();
  for (const label of ["Story view", "Return to village"]) {
    expect(agent.snapshot().some((entry) => entry.label === label)).toBe(true);
    await act(async () => {
      await agent.act({ steps: [{ ref: label, action: "press" }] });
    });
  }
  expect(screen.getByRole("button", { name: "Story view" })).toBeTruthy();
});
