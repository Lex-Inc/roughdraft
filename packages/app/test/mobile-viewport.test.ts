import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ensureElementVisible,
  setupVisualViewportListener,
  updateViewportCssVariables,
} from "../src/mobile-viewport";

describe("mobile-viewport", () => {
  let originalVisualViewport: VisualViewport | undefined;

  beforeEach(() => {
    originalVisualViewport = window.visualViewport;
  });

  afterEach(() => {
    Object.defineProperty(window, "visualViewport", {
      value: originalVisualViewport,
      configurable: true,
      writable: true,
    });
    document.documentElement.style.removeProperty("--visual-viewport-height");
    document.documentElement.style.removeProperty("--keyboard-inset-bottom");
    vi.restoreAllMocks();
  });

  it("sets CSS variables correctly when visualViewport shrinks (virtual keyboard opens)", () => {
    Object.defineProperty(window, "innerHeight", {
      value: 800,
      configurable: true,
      writable: true,
    });

    const listeners = new Map<string, () => void>();
    const mockVisualViewport = {
      height: 500, // 300px keyboard
      width: 412,
      offsetTop: 0,
      offsetLeft: 0,
      pageTop: 0,
      pageLeft: 0,
      scale: 1,
      addEventListener: vi.fn((event, cb) => {
        listeners.set(event, cb);
      }),
      removeEventListener: vi.fn((event) => {
        listeners.delete(event);
      }),
    } as unknown as VisualViewport;

    Object.defineProperty(window, "visualViewport", {
      value: mockVisualViewport,
      configurable: true,
      writable: true,
    });

    const updateCallback = vi.fn();
    const cleanup = setupVisualViewportListener(updateCallback);

    expect(updateCallback).toHaveBeenCalledWith({
      visualViewportHeight: 500,
      keyboardInsetBottom: 300,
    });

    expect(
      document.documentElement.style.getPropertyValue(
        "--visual-viewport-height",
      ),
    ).toBe("500px");
    expect(
      document.documentElement.style.getPropertyValue(
        "--keyboard-inset-bottom",
      ),
    ).toBe("300px");

    // Simulate keyboard closing
    // @ts-expect-error mutating mock
    mockVisualViewport.height = 800;
    const resizeListener = listeners.get("resize");
    resizeListener?.();

    expect(
      document.documentElement.style.getPropertyValue(
        "--visual-viewport-height",
      ),
    ).toBe("800px");
    expect(
      document.documentElement.style.getPropertyValue(
        "--keyboard-inset-bottom",
      ),
    ).toBe("0px");

    // Verify cleanup
    cleanup();
    expect(mockVisualViewport.removeEventListener).toHaveBeenCalledWith(
      "resize",
      expect.any(Function),
    );
    expect(mockVisualViewport.removeEventListener).toHaveBeenCalledWith(
      "scroll",
      expect.any(Function),
    );
  });

  it("handles fallback gracefully when visualViewport is not supported", () => {
    Object.defineProperty(window, "visualViewport", {
      value: undefined,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(window, "innerHeight", {
      value: 750,
      configurable: true,
      writable: true,
    });

    const state = updateViewportCssVariables();
    expect(state.visualViewportHeight).toBe(750);
    expect(state.keyboardInsetBottom).toBe(0);
    expect(
      document.documentElement.style.getPropertyValue(
        "--visual-viewport-height",
      ),
    ).toBe("750px");
    expect(
      document.documentElement.style.getPropertyValue(
        "--keyboard-inset-bottom",
      ),
    ).toBe("0px");
  });

  it("calls scrollIntoView on element when ensureElementVisible is invoked", () => {
    const el = document.createElement("input");
    el.scrollIntoView = vi.fn();

    ensureElementVisible(el);
    expect(el.scrollIntoView).toHaveBeenCalledWith({
      behavior: "smooth",
      block: "nearest",
    });
  });
});
