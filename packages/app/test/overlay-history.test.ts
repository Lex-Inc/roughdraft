import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  OVERLAY_PRIORITIES,
  overlayHistoryManager,
} from "../src/overlay-history";

describe("overlayHistoryManager (Android Back Button Precedence)", () => {
  beforeEach(() => {
    overlayHistoryManager.reset();
  });

  afterEach(() => {
    overlayHistoryManager.reset();
    vi.restoreAllMocks();
  });

  it("assigns the exact approved priority values", () => {
    // 1. Completion sheet (highest)
    // 2. Review drawer
    // 3. Modal / popover
    expect(OVERLAY_PRIORITIES["completion-sheet"]).toBe(30);
    expect(OVERLAY_PRIORITIES["review-drawer"]).toBe(20);
    expect(OVERLAY_PRIORITIES["modal-popover"]).toBe(10);
    expect(OVERLAY_PRIORITIES["completion-sheet"]).toBeGreaterThan(
      OVERLAY_PRIORITIES["review-drawer"],
    );
    expect(OVERLAY_PRIORITIES["review-drawer"]).toBeGreaterThan(
      OVERLAY_PRIORITIES["modal-popover"],
    );
  });

  it("closes the mobile review completion sheet first when multiple overlays are active", () => {
    const closeCompletion = vi.fn();
    const closeDrawer = vi.fn();
    const closePopover = vi.fn();

    // Register modal popover, review drawer, and completion sheet
    overlayHistoryManager.register({
      id: "test-popover",
      type: "modal-popover",
      priority: OVERLAY_PRIORITIES["modal-popover"],
      close: closePopover,
    });

    overlayHistoryManager.register({
      id: "test-drawer",
      type: "review-drawer",
      priority: OVERLAY_PRIORITIES["review-drawer"],
      close: closeDrawer,
    });

    overlayHistoryManager.register({
      id: "test-completion",
      type: "completion-sheet",
      priority: OVERLAY_PRIORITIES["completion-sheet"],
      close: closeCompletion,
    });

    // Verify active overlays list order
    const active = overlayHistoryManager.getActiveOverlays();
    expect(active.map((o) => o.id)).toEqual([
      "test-completion",
      "test-drawer",
      "test-popover",
    ]);

    // Simulate Android Back Button (popstate event #1)
    window.dispatchEvent(new PopStateEvent("popstate"));

    // Precedence 1: completion sheet closed
    expect(closeCompletion).toHaveBeenCalledTimes(1);
    expect(closeDrawer).not.toHaveBeenCalled();
    expect(closePopover).not.toHaveBeenCalled();

    // Completion sheet unregisters upon closing
    overlayHistoryManager.unregister("test-completion");

    // Simulate Android Back Button (popstate event #2)
    window.dispatchEvent(new PopStateEvent("popstate"));

    // Precedence 2: review drawer closed
    expect(closeDrawer).toHaveBeenCalledTimes(1);
    expect(closePopover).not.toHaveBeenCalled();

    // Review drawer unregisters upon closing
    overlayHistoryManager.unregister("test-drawer");

    // Simulate Android Back Button (popstate event #3)
    window.dispatchEvent(new PopStateEvent("popstate"));

    // Precedence 3: modal / popover closed
    expect(closePopover).toHaveBeenCalledTimes(1);

    // Modal unregisters upon closing
    overlayHistoryManager.unregister("test-popover");

    // Precedence 4: no overlays left; popstate event #4 does nothing
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(closeCompletion).toHaveBeenCalledTimes(1);
    expect(closeDrawer).toHaveBeenCalledTimes(1);
    expect(closePopover).toHaveBeenCalledTimes(1);
  });

  it("handles manual close without closing underlying overlays", () => {
    const backSpy = vi
      .spyOn(window.history, "back")
      .mockImplementation(() => {});
    const closeDrawer = vi.fn();
    const closeCompletion = vi.fn();

    overlayHistoryManager.register({
      id: "drawer",
      type: "review-drawer",
      priority: OVERLAY_PRIORITIES["review-drawer"],
      close: closeDrawer,
    });

    overlayHistoryManager.register({
      id: "completion",
      type: "completion-sheet",
      priority: OVERLAY_PRIORITIES["completion-sheet"],
      close: closeCompletion,
    });

    // User manually closes the completion sheet (clicks X / cancel)
    overlayHistoryManager.unregister("completion");

    // history.back() was called to pop the synthetic entry
    expect(backSpy).toHaveBeenCalledTimes(1);

    // The resulting popstate from history.back() should be ignored
    window.dispatchEvent(new PopStateEvent("popstate"));

    // The drawer should NOT have been closed!
    expect(closeDrawer).not.toHaveBeenCalled();

    // Now if the user taps Android back button, the drawer closes
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(closeDrawer).toHaveBeenCalledTimes(1);
  });
});
