import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { HoldButton } from "@/components/shared/HoldButton";
import { TouchChrome } from "@/components/shared/TouchChrome";
import { blocksNativeTouchMenu } from "@/lib/touchChrome";

afterEach(cleanup);

describe("mobile touch chrome", () => {
  it("blocks the selection menu on controls and play surfaces, and leaves typed fields alone", () => {
    const shell = document.createElement("div");
    shell.setAttribute("data-touch-chrome", "");
    const score = document.createElement("span");
    score.textContent = "120 m";
    const name = document.createElement("input");
    const page = document.createElement("p");
    page.textContent = "Start a party or enter a friend’s code.";
    shell.append(score, name);

    expect(blocksNativeTouchMenu(score)).toBe(true);
    expect(blocksNativeTouchMenu(name)).toBe(false);
    expect(blocksNativeTouchMenu(page)).toBe(false);

    render(
      <>
        <TouchChrome />
        <button type="button">Start a party</button>
        <input aria-label="Party code" />
      </>
    );

    const buttonMenu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    screen.getByRole("button", { name: "Start a party" }).dispatchEvent(buttonMenu);
    expect(buttonMenu.defaultPrevented).toBe(true);

    const fieldMenu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    screen.getByRole("textbox", { name: "Party code" }).dispatchEvent(fieldMenu);
    expect(fieldMenu.defaultPrevented).toBe(false);
  });

  it("holds a pilot control until the finger lifts, including after the thumb slides off", () => {
    function Pad() {
      const [held, setHeld] = useState(false);
      return (
        <>
          <HoldButton
            aria-label="Jump"
            onHoldStart={() => setHeld(true)}
            onHoldEnd={() => setHeld(false)}
          >
            JUMP
          </HoldButton>
          <output>{held ? "held" : "idle"}</output>
        </>
      );
    }

    render(<Pad />);
    const jump = screen.getByRole("button", { name: "Jump" });
    jump.setPointerCapture = () => {};
    jump.hasPointerCapture = () => true;

    fireEvent.pointerDown(jump, { button: 0, pointerId: 1, pointerType: "touch", isPrimary: true });
    expect(screen.getByText("held")).toBeTruthy();
    expect(jump.getAttribute("data-touch")).toBe("hold");

    fireEvent.pointerLeave(jump, { button: 0, pointerId: 1, pointerType: "touch" });
    expect(screen.getByText("held")).toBeTruthy();

    fireEvent.pointerUp(jump, { button: 0, pointerId: 1, pointerType: "touch" });
    expect(screen.getByText("idle")).toBeTruthy();

    const menu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    jump.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
  });

  it("releases a held control if the HoldButton unmounts mid-press", () => {
    let ended = 0;
    const { unmount } = render(
      <HoldButton
        aria-label="Boost"
        onHoldStart={() => {}}
        onHoldEnd={() => {
          ended += 1;
        }}
      >
        BOOST
      </HoldButton>
    );

    const boost = screen.getByRole("button", { name: "Boost" });
    fireEvent.pointerDown(boost, { button: 0, pointerId: 1, pointerType: "touch", isPrimary: true });
    expect(ended).toBe(0);

    unmount();
    expect(ended).toBe(1);
  });
});
