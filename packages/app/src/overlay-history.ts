/**
 * Centralized overlay history manager for Android hardware/gesture back-button
 * navigation with strict four-level precedence:
 *
 * 1. Close mobile review completion sheet (priority: 30)
 * 2. Close mobile review drawer (priority: 20)
 * 3. Close active modal or popover (priority: 10)
 * 4. Only when no overlay is active, allow normal browser history navigation.
 */

import { useEffect, useRef } from "react";

export type OverlayType =
  | "completion-sheet"
  | "review-drawer"
  | "modal-popover";

export const OVERLAY_PRIORITIES: Record<OverlayType, number> = {
  "completion-sheet": 30,
  "review-drawer": 20,
  "modal-popover": 10,
};

export interface OverlayEntry {
  id: string;
  type: OverlayType;
  priority: number;
  close: () => void;
}

class OverlayHistoryManager {
  private overlays = new Map<string, OverlayEntry>();
  private closingViaPopstate = new Set<string>();
  private pendingManualPops = 0;
  private isListening = false;

  private handlePopState = (_event: PopStateEvent) => {
    if (this.pendingManualPops > 0) {
      this.pendingManualPops--;
      return;
    }

    if (this.overlays.size === 0) {
      // Level 4: No overlay is active, allow normal browser navigation.
      return;
    }

    // Sort active overlays by priority descending.
    const sorted = Array.from(this.overlays.values()).sort(
      (a, b) => b.priority - a.priority,
    );

    const highest = sorted[0];
    if (highest) {
      this.closingViaPopstate.add(highest.id);
      this.overlays.delete(highest.id);
      highest.close();
    }
  };

  private ensureListener() {
    if (!this.isListening && typeof window !== "undefined") {
      window.addEventListener("popstate", this.handlePopState);
      this.isListening = true;
    }
  }

  private removeListenerIfEmpty() {
    if (
      this.overlays.size === 0 &&
      this.isListening &&
      typeof window !== "undefined"
    ) {
      window.removeEventListener("popstate", this.handlePopState);
      this.isListening = false;
    }
  }

  register(entry: OverlayEntry) {
    if (typeof window === "undefined") return;
    this.ensureListener();

    if (!this.overlays.has(entry.id)) {
      this.overlays.set(entry.id, entry);
      try {
        window.history.pushState({ roughdraftOverlay: entry.id }, "");
      } catch {
        // Ignore environments where pushState fails
      }
    } else {
      this.overlays.set(entry.id, entry);
    }
  }

  unregister(id: string) {
    if (typeof window === "undefined") return;

    const hadOverlay = this.overlays.has(id);
    const wasPopped = this.closingViaPopstate.has(id);
    this.overlays.delete(id);

    if (wasPopped) {
      this.closingViaPopstate.delete(id);
    } else if (hadOverlay) {
      // Closed manually (not via Android back button popstate).
      // Pop the synthetic history entry we pushed when opening.
      try {
        this.pendingManualPops++;
        window.history.back();
      } catch {
        this.pendingManualPops = Math.max(0, this.pendingManualPops - 1);
      }
    }

    this.removeListenerIfEmpty();
  }

  getActiveOverlays(): OverlayEntry[] {
    return Array.from(this.overlays.values()).sort(
      (a, b) => b.priority - a.priority,
    );
  }

  /**
   * For testing purposes: reset the manager state and unregister any listeners.
   */
  reset() {
    if (this.isListening && typeof window !== "undefined") {
      window.removeEventListener("popstate", this.handlePopState);
      this.isListening = false;
    }
    this.overlays.clear();
    this.closingViaPopstate.clear();
    this.pendingManualPops = 0;
  }
}

export const overlayHistoryManager = new OverlayHistoryManager();

export interface UseBackOverlayOptions {
  id: string;
  type: OverlayType;
  isOpen: boolean;
  onClose: () => void;
  enabled?: boolean;
}

/**
 * Hook to automatically register an overlay with the history manager
 * when open, ensuring Android back-button precedence.
 */
export function useBackOverlay({
  id,
  type,
  isOpen,
  onClose,
  enabled = true,
}: UseBackOverlayOptions) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!enabled || !isOpen) return;

    const priority = OVERLAY_PRIORITIES[type];
    overlayHistoryManager.register({
      id,
      type,
      priority,
      close: () => onCloseRef.current(),
    });

    return () => {
      overlayHistoryManager.unregister(id);
    };
  }, [enabled, id, isOpen, type]);
}
