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
  // https://github.com/radix-ui/primitives/issues/420#issuecomment-771615182
  global.ResizeObserver = class ResizeObserver {
    cb: (d: unknown) => void;
    constructor(cb: (d: unknown) => void) {
      this.cb = cb;
    }
    observe() {
      this.cb([{ borderBoxSize: { inlineSize: 0, blockSize: 0 } }]);
    }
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
});

afterAll(() => {
  // @ts-expect-error cleanup
  delete global.ResizeObserver;
  // @ts-expect-error cleanup
  delete global.DOMRect;
  // @ts-expect-error cleanup
  delete global.IS_REACT_ACT_ENVIRONMENT;
});
