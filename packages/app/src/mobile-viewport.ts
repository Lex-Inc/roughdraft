/**
 * Dynamic viewport and visualViewport listener for Android/mobile keyboard adjustments.
 *
 * Updates CSS variables:
 * - `--keyboard-inset-bottom`: Virtual keyboard height in pixels (0px when keyboard is closed).
 * - `--visual-viewport-height`: Current visible height of the viewport excluding keyboard.
 */

import { useEffect, useState } from "react";

export interface MobileViewportState {
  visualViewportHeight: number;
  keyboardInsetBottom: number;
}

export function updateViewportCssVariables(): MobileViewportState {
  if (typeof window === "undefined") {
    return { visualViewportHeight: 0, keyboardInsetBottom: 0 };
  }

  const visualViewport = window.visualViewport;
  if (!visualViewport) {
    const height = window.innerHeight;
    document.documentElement.style.setProperty(
      "--visual-viewport-height",
      `${height}px`,
    );
    document.documentElement.style.setProperty(
      "--keyboard-inset-bottom",
      "0px",
    );
    return { visualViewportHeight: height, keyboardInsetBottom: 0 };
  }

  const visualHeight = visualViewport.height;
  const layoutHeight = window.innerHeight;
  // When keyboard opens, visualViewport height shrinks relative to innerHeight
  const offsetTop = visualViewport.offsetTop || 0;
  const keyboardInset = Math.max(
    0,
    Math.round(layoutHeight - visualHeight - offsetTop),
  );

  document.documentElement.style.setProperty(
    "--visual-viewport-height",
    `${visualHeight}px`,
  );
  document.documentElement.style.setProperty(
    "--keyboard-inset-bottom",
    `${keyboardInset}px`,
  );

  return {
    visualViewportHeight: visualHeight,
    keyboardInsetBottom: keyboardInset,
  };
}

export function setupVisualViewportListener(
  onUpdate?: (state: MobileViewportState) => void,
): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  const handleUpdate = () => {
    const state = updateViewportCssVariables();
    onUpdate?.(state);
  };

  // Run immediately
  handleUpdate();

  const visualViewport = window.visualViewport;
  if (visualViewport) {
    visualViewport.addEventListener("resize", handleUpdate);
    visualViewport.addEventListener("scroll", handleUpdate);

    return () => {
      visualViewport.removeEventListener("resize", handleUpdate);
      visualViewport.removeEventListener("scroll", handleUpdate);
    };
  }

  window.addEventListener("resize", handleUpdate);
  return () => {
    window.removeEventListener("resize", handleUpdate);
  };
}

export function useMobileViewport(): MobileViewportState {
  const [viewportState, setViewportState] = useState<MobileViewportState>(
    () => {
      if (typeof window === "undefined") {
        return { visualViewportHeight: 0, keyboardInsetBottom: 0 };
      }
      const visualViewport = window.visualViewport;
      const height = visualViewport
        ? visualViewport.height
        : window.innerHeight;
      return {
        visualViewportHeight: height,
        keyboardInsetBottom: 0,
      };
    },
  );

  useEffect(() => {
    return setupVisualViewportListener(setViewportState);
  }, []);

  return viewportState;
}

/**
 * Ensures an input or active element is not clipped by scrolling it into view
 * within the active visual viewport.
 */
export function ensureElementVisible(element: HTMLElement | null) {
  if (!element || typeof element.scrollIntoView !== "function") return;
  element.scrollIntoView({ behavior: "smooth", block: "nearest" });
}
