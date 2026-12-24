import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  StudioWorkshopPanel,
  STUDIO_GESTURE_LABELS,
} from "../studio/StudioWorkshopPanel";
import {
  createCritterWorkshopControls,
  type CritterGesture,
  type CritterWorkshopControls,
} from "../critters/critterWorkshop";
import {
  createCrateExercisePose,
  createCrateExerciseStatus,
  evaluateCrateExercise,
  type CrateExerciseStatus,
} from "../studio/studioCrateExercise";

afterEach(cleanup);

function Harness() {
  const [controls, setControls] = useState<CritterWorkshopControls>(() =>
    createCritterWorkshopControls()
  );
  const [gesture, setGesture] = useState<CritterGesture>("none");
  return (
    <StudioWorkshopPanel
      controls={controls}
      gesture={gesture}
      onChange={(next) =>
        setControls((previous) => createCritterWorkshopControls({ ...previous, ...next }))
      }
      onGesture={setGesture}
    />
  );
}

describe("StudioWorkshopPanel", () => {
  it("renders and drives every animation-workshop control", () => {
    render(<Harness />);
    expect(screen.getByLabelText("Animation Workshop")).toBeTruthy();

    const pause = screen.getByRole("button", { name: "Pause animation" });
    fireEvent.click(pause);
    const play = screen.getByRole("button", { name: "Play animation" });
    expect(play.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(play);
    expect(
      screen.getByRole("button", { name: "Pause animation" })
    ).toBeTruthy();

    const speed = screen.getByLabelText("Animation speed") as HTMLInputElement;
    fireEvent.change(speed, { target: { value: "1.5" } });
    expect(speed.value).toBe("1.5");

    const weight = screen.getByLabelText("Carry weight") as HTMLInputElement;
    fireEvent.change(weight, { target: { value: "0.8" } });
    expect(weight.value).toBe("0.8");

    const gazeX = screen.getByLabelText("Gaze horizontal") as HTMLInputElement;
    fireEvent.change(gazeX, { target: { value: "-0.5" } });
    expect(gazeX.value).toBe("-0.5");

    const gazeY = screen.getByLabelText("Gaze vertical") as HTMLInputElement;
    fireEvent.change(gazeY, { target: { value: "0.25" } });
    expect(gazeY.value).toBe("0.25");

    const lift = screen.getByLabelText("Prop lift") as HTMLInputElement;
    fireEvent.change(lift, { target: { value: "0.75" } });
    expect(lift.value).toBe("0.75");

    const contact = screen.getByRole("button", { name: "Foot contact" });
    expect(contact.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(contact);
    expect(contact.getAttribute("aria-pressed")).toBe("false");
    expect(contact.textContent).toBe("Off");

    const gesture = screen.getByLabelText("Gesture") as HTMLSelectElement;
    expect(gesture.value).toBe("none");
    fireEvent.change(gesture, { target: { value: "tug" } });
    expect(gesture.value).toBe("tug");
    expect(
      screen.getByRole("option", { name: STUDIO_GESTURE_LABELS.cheer })
    ).toBeTruthy();
    fireEvent.change(gesture, { target: { value: "cheer" } });
    expect(gesture.value).toBe("cheer");
  });
});

function crateStatusAt(time: number): CrateExerciseStatus {
  const pose = evaluateCrateExercise(time, createCrateExercisePose());
  const status = createCrateExerciseStatus();
  return {
    ...status,
    active: true,
    playing: false,
    time: pose.time,
    completed: pose.completed,
    phase: pose.phase,
    phaseIndex: pose.phaseIndex,
    phaseLabel: pose.phaseLabel,
    phaseProgress: pose.phaseProgress,
    crateGrounded: pose.crateGrounded,
    crateHeld: pose.crateHeld,
    handContact: pose.handContact,
    leftHandContact: pose.leftHandContact,
    rightHandContact: pose.rightHandContact,
    groundHold: pose.groundHold,
    released: pose.released,
    emptyHanded: pose.emptyHanded,
    separation: pose.separation,
    contactWeight: pose.crateContactWeight,
    holdBlend: pose.crateHoldBlend,
  };
}

function CrateHarness() {
  const [controls, setControls] = useState<CritterWorkshopControls>(() =>
    createCritterWorkshopControls()
  );
  const [gesture, setGesture] = useState<CritterGesture>("none");
  const [crate, setCrate] = useState<CrateExerciseStatus>(() =>
    createCrateExerciseStatus()
  );
  const [replays, setReplays] = useState(0);
  return (
    <div>
      <span data-testid="replays">{replays}</span>
      <StudioWorkshopPanel
        controls={controls}
        gesture={gesture}
        onChange={(next) =>
          setControls((previous) =>
            createCritterWorkshopControls({ ...previous, ...next })
          )
        }
        onGesture={setGesture}
        crateExercise={crate}
        onCrateExercise={(active) =>
          setCrate(
            active
              ? crateStatusAt(2.8)
              : createCrateExerciseStatus()
          )
        }
        onCrateReplay={() => {
          setReplays((value) => value + 1);
          setCrate(crateStatusAt(0));
        }}
        onCrateTime={(time) => setCrate(crateStatusAt(time))}
      />
    </div>
  );
}

describe("StudioWorkshopPanel crate exercise controls", () => {
  it("toggles, replays, scrubs and reports stage/contact status", () => {
    render(<CrateHarness />);
    const toggle = screen.getByRole("button", { name: "Crate exercise" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(toggle.textContent).toBe("Off");
    expect(screen.queryByText("Bent grip")).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(toggle.textContent).toBe("On");
    const phase = screen.getByRole("status", { name: "Crate exercise phase" });
    expect(phase.textContent).toBe("Bent grip");
    expect(phase.getAttribute("data-crate-phase")).toBe("grip");
    const contacts = screen.getByLabelText("Crate exercise contacts");
    expect(contacts.getAttribute("data-crate-grounded")).toBe("true");
    expect(contacts.getAttribute("data-crate-hand-contact")).toBe("true");
    expect(contacts.textContent).toContain("Crate grounded");

    const timeline = screen.getByLabelText(
      "Crate exercise timeline"
    ) as HTMLInputElement;
    fireEvent.change(timeline, { target: { value: "5" } });
    expect(timeline.value).toBe("5");
    expect(
      screen.getByRole("status", { name: "Crate exercise phase" }).textContent
    ).toBe("Weighted carry");
    expect(
      screen.getByLabelText("Crate exercise contacts").textContent
    ).toContain("Crate lifted");

    fireEvent.click(
      screen.getByRole("button", { name: "Replay crate exercise" })
    );
    expect(screen.getByTestId("replays").textContent).toBe("1");
    expect(
      screen.getByRole("status", { name: "Crate exercise phase" }).textContent
    ).toBe("Ready");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByText("Ready")).toBeNull();
  });
});
