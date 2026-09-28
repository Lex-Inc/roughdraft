import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// @ts-expect-error react act flag
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import { MobileReviewCompletionSheet } from "../src/MobileReviewCompletionSheet";
import { overlayHistoryManager } from "../src/overlay-history";

function queryByTestId<T extends Element = HTMLElement>(
  container: ParentNode,
  testId: string,
) {
  return container.querySelector<T>(`[data-testid="${testId}"]`);
}

function getByTestId<T extends Element = HTMLElement>(
  container: ParentNode,
  testId: string,
) {
  const element = queryByTestId<T>(container, testId);
  expect(element).not.toBeNull();
  return element as T;
}

async function click(element: Element) {
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
  });
}

describe("MobileReviewCompletionSheet", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    overlayHistoryManager.reset();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    overlayHistoryManager.reset();
    vi.restoreAllMocks();
  });

  it("renders summary counts for comments and suggestions", async () => {
    await act(async () => {
      root.render(
        <MobileReviewCompletionSheet
          isOpen={true}
          onClose={vi.fn()}
          reviewHandoffState="idle"
          reviewCompleteTitle="Review Delivered"
          onCompleteReview={vi.fn()}
          commentCount={4}
          suggestionCount={2}
          saveState="saved"
          diskChangeState="clean"
          activeDocumentPath="notes.md"
          documentFilenameLabel="notes.md"
        />,
      );
    });

    const commentsSummary = getByTestId(
      container,
      "mobile-review-summary-comments",
    );
    expect(commentsSummary.textContent).toContain("4 comments");

    const suggestionsSummary = getByTestId(
      container,
      "mobile-review-summary-suggestions",
    );
    expect(suggestionsSummary.textContent).toContain("2 suggestions");
  });

  it("allows entering an optional overall comment and submitting", async () => {
    const onCompleteReview = vi.fn().mockResolvedValue(undefined);

    await act(async () => {
      root.render(
        <MobileReviewCompletionSheet
          isOpen={true}
          onClose={vi.fn()}
          reviewHandoffState="idle"
          reviewCompleteTitle="Review Delivered"
          onCompleteReview={onCompleteReview}
          commentCount={1}
          suggestionCount={1}
          saveState="saved"
          diskChangeState="clean"
          activeDocumentPath="notes.md"
          documentFilenameLabel="notes.md"
        />,
      );
    });

    const textarea = getByTestId<HTMLTextAreaElement>(
      container,
      "mobile-review-completion-comment",
    );

    await act(async () => {
      const nativeSetter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )?.set;
      nativeSetter?.call(textarea, "Great changes, ready to merge!");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
      textarea.dispatchEvent(new Event("change", { bubbles: true }));
      await Promise.resolve();
    });

    const submitBtn = getByTestId(container, "mobile-review-completion-submit");
    await click(submitBtn);

    expect(onCompleteReview).toHaveBeenCalledWith({
      overallComment: "Great changes, ready to merge!",
    });
  });

  it("displays save error warning and blocks submission when saveError is provided", async () => {
    const onCompleteReview = vi.fn();

    await act(async () => {
      root.render(
        <MobileReviewCompletionSheet
          isOpen={true}
          onClose={vi.fn()}
          reviewHandoffState="idle"
          reviewCompleteTitle="Review Delivered"
          onCompleteReview={onCompleteReview}
          commentCount={2}
          suggestionCount={1}
          saveState="unsaved"
          diskChangeState="clean"
          activeDocumentPath="notes.md"
          documentFilenameLabel="notes.md"
          saveError="Disk unavailable (EACCES)"
        />,
      );
    });

    const errorWarning = getByTestId(
      container,
      "mobile-review-completion-save-error",
    );
    expect(errorWarning.textContent).toContain("Disk unavailable (EACCES)");

    const submitBtn = getByTestId<HTMLButtonElement>(
      container,
      "mobile-review-completion-submit",
    );
    expect(submitBtn.disabled).toBe(true);
  });

  it("renders delivered state with title, message, and copy line button", async () => {
    const onCopy = vi.fn();

    await act(async () => {
      root.render(
        <MobileReviewCompletionSheet
          isOpen={true}
          onClose={vi.fn()}
          reviewHandoffState="notified"
          reviewCompleteTitle="Agent Dispatched"
          onCompleteReview={vi.fn()}
          commentCount={2}
          suggestionCount={0}
          saveState="saved"
          diskChangeState="clean"
          activeDocumentPath="spec.md"
          documentFilenameLabel="spec.md"
          onCopyMessage={onCopy}
        />,
      );
    });

    expect(
      getByTestId(container, "mobile-review-completion-delivered"),
    ).toBeDefined();
    const status = getByTestId(container, "mobile-review-completion-status");
    expect(status.textContent).toContain("Agent Dispatched");

    const copyBtn = getByTestId(
      container,
      "mobile-review-completion-copy-message",
    );
    await click(copyBtn);
    expect(onCopy).toHaveBeenCalledWith(
      "I've finished reviewing spec.md in Roughdraft.",
    );
  });

  it("renders undelivered state when watcher is disconnected", async () => {
    await act(async () => {
      root.render(
        <MobileReviewCompletionSheet
          isOpen={true}
          onClose={vi.fn()}
          reviewHandoffState="undelivered"
          reviewCompleteTitle="Review Complete"
          onCompleteReview={vi.fn()}
          commentCount={1}
          suggestionCount={0}
          saveState="saved"
          diskChangeState="clean"
          activeDocumentPath="spec.md"
          documentFilenameLabel="spec.md"
        />,
      );
    });

    expect(
      getByTestId(container, "mobile-review-completion-undelivered"),
    ).toBeDefined();
    const status = getByTestId(container, "mobile-review-completion-status");
    expect(status.textContent).toContain("No agent is watching now");
  });

  it("closes with 200ms slide-out animation when close button is clicked", async () => {
    vi.useFakeTimers();
    const onClose = vi.fn();

    await act(async () => {
      root.render(
        <MobileReviewCompletionSheet
          isOpen={true}
          onClose={onClose}
          reviewHandoffState="idle"
          reviewCompleteTitle="Complete"
          onCompleteReview={vi.fn()}
          commentCount={1}
          suggestionCount={0}
          saveState="saved"
          diskChangeState="clean"
          activeDocumentPath="spec.md"
          documentFilenameLabel="spec.md"
        />,
      );
    });

    const closeBtn = getByTestId(container, "mobile-review-completion-close");
    await click(closeBtn);

    // Should not call onClose immediately (animating 200ms slide-out)
    expect(onClose).not.toHaveBeenCalled();

    // Fast-forward 200ms
    act(() => {
      vi.advanceTimersByTime(200);
    });

    expect(onClose).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
