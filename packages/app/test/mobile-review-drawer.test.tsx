import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// @ts-expect-error react act flag
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import type { CriticComment } from "../src/critic-markup";
import type { CommentGroupAnchor } from "../src/document-comments";
import type { CriticChangeRailItem } from "../src/DocumentReviewRail";
import {
  MobileReviewBadge,
  MobileReviewDrawer,
} from "../src/MobileReviewDrawer";

async function click(element: Element) {
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
  });
}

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

describe("MobileReviewDrawer and MobileReviewBadge", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  const mockComment1: CriticComment = {
    id: "c1",
    content: "First test comment",
    createdAt: "2026-09-27T12:00:00.000Z",
    authorType: "user",
  };

  const mockComment2: CriticComment = {
    id: "c2",
    content: "Second test comment",
    createdAt: "2026-09-27T12:05:00.000Z",
    authorType: "user",
  };

  const mockComments = new Map<string, CriticComment>([
    ["c1", mockComment1],
    ["c2", mockComment2],
  ]);

  const mockCommentGroups: CommentGroupAnchor[] = [
    {
      key: "group-1",
      commentIds: ["c1"],
      anchorTop: 100,
      anchorBottom: 120,
    },
    {
      key: "group-2",
      commentIds: ["c2"],
      anchorTop: 200,
      anchorBottom: 220,
    },
  ];

  const mockSuggestion1: CriticChangeRailItem = {
    changeId: "s1",
    kind: "addition",
    oldText: "",
    newText: "Added text",
    commentIds: [],
    anchorTop: 50,
    anchorBottom: 70,
    change: {
      changeId: "s1",
      kind: "addition",
      authorType: "user",
      createdAt: "2026-09-27T12:10:00.000Z",
    },
  };

  const mockSuggestion2: CriticChangeRailItem = {
    changeId: "s2",
    kind: "deletion",
    oldText: "Deleted text",
    newText: "",
    commentIds: [],
    anchorTop: 150,
    anchorBottom: 170,
    change: {
      changeId: "s2",
      kind: "deletion",
      authorType: "user",
      createdAt: "2026-09-27T12:15:00.000Z",
    },
  };

  const mockSuggestion3: CriticChangeRailItem = {
    changeId: "s3",
    kind: "substitution-old",
    oldText: "Original text",
    newText: "Replacement text",
    commentIds: [],
    anchorTop: 250,
    anchorBottom: 270,
    change: {
      changeId: "s3",
      kind: "substitution-old",
      authorType: "user",
      createdAt: "2026-09-27T12:20:00.000Z",
    },
  };

  const mockSuggestions = [mockSuggestion1, mockSuggestion2, mockSuggestion3];

  it("renders MobileReviewBadge with total comments and suggestions count", async () => {
    const onClick = vi.fn();
    await act(async () => {
      root.render(
        <MobileReviewBadge
          commentCount={2}
          suggestionCount={3}
          onClick={onClick}
        />,
      );
    });

    const badge = getByTestId(container, "mobile-review-badge");
    expect(badge.textContent).toContain("Comments (2)");
    expect(badge.textContent).toContain("Suggestions (3)");
  });

  it("does not render MobileReviewBadge when counts are zero", async () => {
    const onClick = vi.fn();
    await act(async () => {
      root.render(
        <MobileReviewBadge
          commentCount={0}
          suggestionCount={0}
          onClick={onClick}
        />,
      );
    });

    expect(queryByTestId(container, "mobile-review-badge")).toBeNull();
  });

  it("clicking MobileReviewBadge triggers onClick callback", async () => {
    const onClick = vi.fn();
    await act(async () => {
      root.render(
        <MobileReviewBadge
          commentCount={1}
          suggestionCount={1}
          onClick={onClick}
        />,
      );
    });

    await click(getByTestId(container, "mobile-review-badge"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("renders MobileReviewDrawer with tabs and items", async () => {
    await act(async () => {
      root.render(
        <MobileReviewDrawer
          isOpen={true}
          onClose={vi.fn()}
          commentGroups={mockCommentGroups}
          comments={mockComments}
          suggestions={mockSuggestions}
          selectedCommentId={null}
          selectedChangeId={null}
          onDeleteComment={vi.fn()}
          onUpdateComment={vi.fn()}
          onReplyComment={vi.fn()}
          onFocusComment={vi.fn()}
          onAcceptSuggestion={vi.fn()}
          onRejectSuggestion={vi.fn()}
          onReplySuggestion={vi.fn()}
          onFocusSuggestion={vi.fn()}
        />,
      );
    });

    expect(getByTestId(container, "mobile-review-drawer")).toBeDefined();
    expect(getByTestId(container, "mobile-review-tab-all")).toBeDefined();
    expect(getByTestId(container, "mobile-review-tab-comments")).toBeDefined();
    expect(
      getByTestId(container, "mobile-review-tab-suggestions"),
    ).toBeDefined();

    // In 'All' tab, comments and suggestions are visible
    expect(getByTestId(container, "comment-thread-c1")).toBeDefined();
    expect(getByTestId(container, "comment-thread-c2")).toBeDefined();
    expect(getByTestId(container, "suggestion-thread-s1")).toBeDefined();
    expect(getByTestId(container, "suggestion-thread-s2")).toBeDefined();
    expect(getByTestId(container, "suggestion-thread-s3")).toBeDefined();
  });

  it("filters items by tab (Comments vs Suggestions)", async () => {
    await act(async () => {
      root.render(
        <MobileReviewDrawer
          isOpen={true}
          onClose={vi.fn()}
          commentGroups={mockCommentGroups}
          comments={mockComments}
          suggestions={mockSuggestions}
          selectedCommentId={null}
          selectedChangeId={null}
          onDeleteComment={vi.fn()}
          onUpdateComment={vi.fn()}
          onReplyComment={vi.fn()}
          onFocusComment={vi.fn()}
          onAcceptSuggestion={vi.fn()}
          onRejectSuggestion={vi.fn()}
          onReplySuggestion={vi.fn()}
          onFocusSuggestion={vi.fn()}
        />,
      );
    });

    // Switch to comments tab
    await click(getByTestId(container, "mobile-review-tab-comments"));
    expect(getByTestId(container, "comment-thread-c1")).toBeDefined();
    expect(queryByTestId(container, "suggestion-thread-s1")).toBeNull();

    // Switch to suggestions tab
    await click(getByTestId(container, "mobile-review-tab-suggestions"));
    expect(getByTestId(container, "suggestion-thread-s1")).toBeDefined();
    expect(queryByTestId(container, "comment-thread-c1")).toBeNull();
  });

  it("suggestion cards render accept, reject, and reply action buttons", async () => {
    const onAccept = vi.fn();
    const onReject = vi.fn();
    const onReply = vi.fn();

    await act(async () => {
      root.render(
        <MobileReviewDrawer
          isOpen={true}
          onClose={vi.fn()}
          commentGroups={mockCommentGroups}
          comments={mockComments}
          suggestions={[mockSuggestion1]}
          selectedCommentId={null}
          selectedChangeId={null}
          onDeleteComment={vi.fn()}
          onUpdateComment={vi.fn()}
          onReplyComment={vi.fn()}
          onFocusComment={vi.fn()}
          onAcceptSuggestion={onAccept}
          onRejectSuggestion={onReject}
          onReplySuggestion={onReply}
          onFocusSuggestion={vi.fn()}
        />,
      );
    });

    const acceptButton = container.querySelector(
      'button[aria-label="Accept suggestion"]',
    ) as HTMLElement;
    const rejectButton = container.querySelector(
      'button[aria-label="Reject suggestion"]',
    ) as HTMLElement;
    const replyButton = container.querySelector(
      'button[aria-label="Reply"]',
    ) as HTMLElement;

    expect(acceptButton).not.toBeNull();
    expect(rejectButton).not.toBeNull();
    expect(replyButton).not.toBeNull();

    await click(acceptButton);
    expect(onAccept).toHaveBeenCalledWith("s1");

    await click(rejectButton);
    expect(onReject).toHaveBeenCalledWith("s1");

    await click(replyButton);
    expect(onReply).toHaveBeenCalledWith("s1");
  });

  it("tapping a comment navigates to highlight and dismisses with 200ms animation", async () => {
    vi.useFakeTimers();
    const onFocusComment = vi.fn();
    const onClose = vi.fn();

    await act(async () => {
      root.render(
        <MobileReviewDrawer
          isOpen={true}
          onClose={onClose}
          commentGroups={mockCommentGroups}
          comments={mockComments}
          suggestions={mockSuggestions}
          selectedCommentId={null}
          selectedChangeId={null}
          onDeleteComment={vi.fn()}
          onUpdateComment={vi.fn()}
          onReplyComment={vi.fn()}
          onFocusComment={onFocusComment}
          onAcceptSuggestion={vi.fn()}
          onRejectSuggestion={vi.fn()}
          onReplySuggestion={vi.fn()}
          onFocusSuggestion={vi.fn()}
        />,
      );
    });

    const threadElement = getByTestId(container, "comment-thread-c1");
    await act(async () => {
      threadElement.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(onFocusComment).toHaveBeenCalledWith("c1");
    // Not dismissed immediately (200ms animation running)
    expect(onClose).not.toHaveBeenCalled();

    // Fast-forward 200ms
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("tapping a suggestion navigates to highlight and dismisses with 200ms animation", async () => {
    vi.useFakeTimers();
    const onFocusSuggestion = vi.fn();
    const onClose = vi.fn();

    await act(async () => {
      root.render(
        <MobileReviewDrawer
          isOpen={true}
          onClose={onClose}
          commentGroups={mockCommentGroups}
          comments={mockComments}
          suggestions={mockSuggestions}
          selectedCommentId={null}
          selectedChangeId={null}
          onDeleteComment={vi.fn()}
          onUpdateComment={vi.fn()}
          onReplyComment={vi.fn()}
          onFocusComment={vi.fn()}
          onAcceptSuggestion={vi.fn()}
          onRejectSuggestion={vi.fn()}
          onReplySuggestion={vi.fn()}
          onFocusSuggestion={onFocusSuggestion}
        />,
      );
    });

    const suggestionCard = getByTestId(container, "suggestion-thread-s1");
    await act(async () => {
      suggestionCard.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(onFocusSuggestion).toHaveBeenCalledWith("s1");
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("close button triggers slide-out and closes after 200ms", async () => {
    vi.useFakeTimers();
    const onClose = vi.fn();

    await act(async () => {
      root.render(
        <MobileReviewDrawer
          isOpen={true}
          onClose={onClose}
          commentGroups={mockCommentGroups}
          comments={mockComments}
          suggestions={mockSuggestions}
          selectedCommentId={null}
          selectedChangeId={null}
          onDeleteComment={vi.fn()}
          onUpdateComment={vi.fn()}
          onReplyComment={vi.fn()}
          onFocusComment={vi.fn()}
          onAcceptSuggestion={vi.fn()}
          onRejectSuggestion={vi.fn()}
          onReplySuggestion={vi.fn()}
          onFocusSuggestion={vi.fn()}
        />,
      );
    });

    const closeButton = getByTestId(container, "mobile-review-drawer-close");
    await act(async () => {
      closeButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(onClose).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("renders draft suggestion input card when active", async () => {
    const onApplyDraft = vi.fn();
    const onCancelDraft = vi.fn();
    const onDraftTextChange = vi.fn();

    await act(async () => {
      root.render(
        <MobileReviewDrawer
          isOpen={true}
          onClose={vi.fn()}
          commentGroups={mockCommentGroups}
          comments={mockComments}
          suggestions={mockSuggestions}
          selectedCommentId={null}
          selectedChangeId={null}
          onDeleteComment={vi.fn()}
          onUpdateComment={vi.fn()}
          onReplyComment={vi.fn()}
          onFocusComment={vi.fn()}
          onAcceptSuggestion={vi.fn()}
          onRejectSuggestion={vi.fn()}
          onReplySuggestion={vi.fn()}
          onFocusSuggestion={vi.fn()}
          draftSuggestion={{
            type: "insertion",
            from: 10,
            to: 10,
            sourceText: "",
            text: "Suggested insertion text",
          }}
          onDraftSuggestionTextChange={onDraftTextChange}
          onApplyDraftSuggestion={onApplyDraft}
          onCancelDraftSuggestion={onCancelDraft}
        />,
      );
    });

    const editor = getByTestId<HTMLTextAreaElement>(
      container,
      "draft-suggestion-editor",
    );
    expect(editor.value).toBe("Suggested insertion text");

    const applyButton = getByTestId(container, "draft-suggestion-action-apply");
    await click(applyButton);
    expect(onApplyDraft).toHaveBeenCalledTimes(1);

    const cancelButton = getByTestId(
      container,
      "draft-suggestion-action-cancel",
    );
    await click(cancelButton);
    expect(onCancelDraft).toHaveBeenCalledTimes(1);
  });
});
