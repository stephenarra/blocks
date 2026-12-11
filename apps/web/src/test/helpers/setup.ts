import { vi, afterAll, beforeAll } from "vitest";
import "@testing-library/jest-dom";
import "whatwg-fetch";

vi.mock("y-websocket", () => {
  const clientID = 1;
  const WebsocketProvider = vi.fn().mockImplementation(() => {
    const map = new Map<number, Record<string, unknown>>();
    return {
      on: vi.fn(),
      off: vi.fn(),
      connect: vi.fn(),
      wsconnected: false,
      awareness: {
        clientID,
        setLocalState: (data: Record<string, unknown>) => {
          map.set(clientID, data);
        },
        setLocalStateField: (prop: string, value: unknown) => {
          map.set(clientID, {
            ...map.get(clientID),
            [prop]: value,
          });
        },
        getLocalState: () => map.get(clientID),
        getStates: () => map,
        on: vi.fn(),
        off: vi.fn(),
      },
      destroy: vi.fn(),
    };
  });
  return { WebsocketProvider };
});

beforeAll(() => {
  global.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;

  global.DOMRect = {
    // @ts-expect-error jsdom polyfill
    fromRect: () => ({
      top: 0,
      left: 0,
      bottom: 0,
      right: 0,
      width: 0,
      height: 0,
    }),
  };

  // @ts-expect-error react act flag
  global.IS_REACT_ACT_ENVIRONMENT = true;

  if (typeof HTMLElement !== "undefined") {
    HTMLElement.prototype.showPopover = function () {};
    HTMLElement.prototype.hidePopover = function () {};
  }
  if (typeof Element !== "undefined") {
    Element.prototype.getAnimations = () => [];
    Element.prototype.scrollIntoView = function () {};
    Element.prototype.checkVisibility = () => true;
    Element.prototype.getClientRects = () => [] as unknown as DOMRectList;
  }
  if (typeof globalThis.CSS === "undefined" || !globalThis.CSS.supports) {
    globalThis.CSS = {
      ...(globalThis.CSS ?? {}),
      supports: () => false,
    } as unknown as typeof CSS;
  }
  if (typeof document !== "undefined") {
    document.elementFromPoint = () => null;
    document.elementsFromPoint = () => [];
    document.head.append(
      Object.assign(document.createElement("style"), {
        textContent: "[popover] { display: block !important }",
      })
    );
  }
});

afterAll(() => {
  // @ts-expect-error cleanup
  delete global.ResizeObserver;
  // @ts-expect-error cleanup
  delete global.DOMRect;
  // @ts-expect-error cleanup
  delete global.IS_REACT_ACT_ENVIRONMENT;
});
