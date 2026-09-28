import type { Editor } from "@tiptap/react";
import { Check, MessageSquare, Pencil, Reply, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CommentEditorList,
  type CommentActionDefinition,
  type CommentActionsRenderContext,
  type CommentContentRenderContext,
} from "./CommentEditorList";
import type { CriticComment } from "./critic-markup";
import {
  buildCommentThreadRailItems,
  type CommentGroupAnchor,
  type CommentThreadRailItem,
} from "./document-comments";
import {
  type CriticChangeRailItem,
  getSuggestionRootComment,
  SuggestionCommentContent,
} from "./DocumentReviewRail";
import { cn } from "./lib/utils";
import { useBackOverlay } from "./overlay-history";
import type { DraftSuggestionState } from "./PageCard";

export interface MobileReviewBadgeProps {
  commentCount: number;
  suggestionCount: number;
  onClick: () => void;
  className?: string;
}

export function MobileReviewBadge({
  commentCount,
  suggestionCount,
  onClick,
  className,
}: MobileReviewBadgeProps) {
  const totalCount = commentCount + suggestionCount;
  if (totalCount === 0) return null;

  return (
    <button
      type="button"
      data-testid="mobile-review-badge"
      aria-label={`Open review drawer: ${commentCount} comments, ${suggestionCount} suggestions`}
      className={cn(
        "fixed bottom-5 right-5 z-40 inline-flex min-h-[44px] items-center gap-2 rounded-full border border-stone-300 dark:border-slate-700 bg-white/95 dark:bg-slate-800/95 px-4 py-2.5 text-sm font-semibold text-stone-800 dark:text-slate-100 shadow-[0_8px_30px_rgb(0,0,0,0.12)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.4)] backdrop-blur-xl transition hover:bg-stone-50 dark:hover:bg-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 dark:focus-visible:ring-slate-500 min-[1100px]:hidden",
        className,
      )}
      onClick={onClick}
    >
      <span className="flex items-center gap-1">
        <span>💬</span>
        <span>Comments ({commentCount})</span>
      </span>
      <span className="text-stone-300 dark:text-slate-600">·</span>
      <span className="flex items-center gap-1">
        <span>✏️</span>
        <span>Suggestions ({suggestionCount})</span>
      </span>
    </button>
  );
}

export interface MobileReviewDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  commentGroups: CommentGroupAnchor[];
  comments: Map<string, CriticComment>;
  suggestions: CriticChangeRailItem[];
  selectedCommentId: string | null;
  selectedChangeId: string | null;
  onDeleteComment: (commentId: string) => void;
  onUpdateComment: (commentId: string, nextContent: string) => void;
  onReplyComment: (commentId: string) => void;
  onFocusComment: (commentId: string) => void;
  onAcceptSuggestion: (changeId: string) => void;
  onRejectSuggestion: (changeId: string) => void;
  onReplySuggestion: (changeId: string) => void;
  onFocusSuggestion: (changeId: string) => void;
  pendingFocusCommentId?: string | null;
  newCommentDraftIds?: string[];
  onAutoFocusComment?: (commentId: string) => void;
  draftSuggestion?: DraftSuggestionState | null;
  onDraftSuggestionTextChange?: (text: string) => void;
  onApplyDraftSuggestion?: () => void;
  onCancelDraftSuggestion?: () => void;
  editor?: Editor | null;
}

export function MobileReviewDrawer({
  isOpen,
  onClose,
  commentGroups,
  comments,
  suggestions,
  selectedCommentId,
  selectedChangeId,
  onDeleteComment,
  onUpdateComment,
  onReplyComment,
  onFocusComment,
  onAcceptSuggestion,
  onRejectSuggestion,
  onReplySuggestion,
  onFocusSuggestion,
  pendingFocusCommentId,
  newCommentDraftIds,
  onAutoFocusComment,
  draftSuggestion,
  onDraftSuggestionTextChange,
  onApplyDraftSuggestion,
  onCancelDraftSuggestion,
  editor: _editor,
}: MobileReviewDrawerProps) {
  const [activeTab, setActiveTab] = useState<
    "all" | "comments" | "suggestions"
  >("all");
  const [isClosing, setIsClosing] = useState(false);
  const closeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftTextareaRef = useRef<HTMLTextAreaElement>(null);

  // Clear pending timeouts on unmount
  useEffect(() => {
    return () => {
      if (closeTimeoutRef.current) {
        clearTimeout(closeTimeoutRef.current);
      }
    };
  }, []);

  const handleDismiss = useCallback(
    (afterDismiss?: () => void) => {
      if (isClosing) return;
      setIsClosing(true);
      closeTimeoutRef.current = setTimeout(() => {
        setIsClosing(false);
        onClose();
        afterDismiss?.();
      }, 200);
    },
    [isClosing, onClose],
  );

  useBackOverlay({
    id: "mobile-review-drawer",
    type: "review-drawer",
    isOpen,
    onClose: () => handleDismiss(),
  });

  const handleItemNavigation = useCallback(
    (navigate: () => void) => {
      navigate();
      handleDismiss();
    },
    [handleDismiss],
  );

  const suggestionCommentIds = useMemo(
    () => new Set(suggestions.flatMap((suggestion) => suggestion.commentIds)),
    [suggestions],
  );

  const visibleCommentThreads = useMemo(
    () =>
      buildCommentThreadRailItems(
        commentGroups
          .map((group) => ({
            ...group,
            commentIds: group.commentIds.filter(
              (commentId) => !suggestionCommentIds.has(commentId),
            ),
          }))
          .filter((group) => group.commentIds.length > 0),
        comments,
      )
        .map((item) => {
          const visibleComments = item.commentIds
            .map((commentId) => comments.get(commentId))
            .filter((comment): comment is CriticComment => Boolean(comment));

          if (visibleComments.length === 0) return null;

          return {
            ...item,
            visibleComments,
          };
        })
        .filter(
          (
            item,
          ): item is CommentThreadRailItem & {
            visibleComments: CriticComment[];
          } => Boolean(item),
        ),
    [commentGroups, comments, suggestionCommentIds],
  );

  const totalCommentCount = visibleCommentThreads.reduce(
    (sum, thread) => sum + thread.visibleComments.length,
    0,
  );
  const totalSuggestionCount = suggestions.length;
  const totalCount = totalCommentCount + totalSuggestionCount;

  if (!isOpen && !isClosing) {
    return null;
  }

  const showComments = activeTab === "all" || activeTab === "comments";
  const showSuggestions = activeTab === "all" || activeTab === "suggestions";

  return (
    <div className="fixed inset-0 z-50 min-[1100px]:hidden">
      {/* Backdrop */}
      <div
        className={cn(
          "fixed inset-0 bg-black/40 backdrop-blur-sm transition-opacity duration-200 ease-out",
          isClosing ? "opacity-0" : "opacity-100",
        )}
        onClick={() => handleDismiss()}
        aria-hidden="true"
      />

      {/* Slide-out Bottom Sheet */}
      <div
        data-testid="mobile-review-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Review Drawer"
        className={cn(
          "fixed inset-x-0 bottom-0 flex max-h-[85vh] flex-col rounded-t-2xl border-t border-stone-200 dark:border-slate-800 bg-stone-50 dark:bg-slate-900 shadow-2xl transition-transform duration-200 ease-out will-change-transform pb-[calc(1rem+env(safe-area-inset-bottom,0px))]",
          isClosing ? "translate-y-full" : "translate-y-0",
        )}
        style={{
          bottom: "var(--keyboard-inset-bottom, 0px)",
          maxHeight: "calc(var(--visual-viewport-height, 100dvh) - 1.5rem)",
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-200 dark:border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              Review
            </h2>
            <span className="rounded-full bg-stone-200 dark:bg-slate-700 px-2 py-0.5 text-xs font-medium text-stone-700 dark:text-slate-300">
              {totalCount}
            </span>
          </div>
          <button
            type="button"
            data-testid="mobile-review-drawer-close"
            aria-label="Close review drawer"
            className="flex size-11 items-center justify-center rounded-full text-stone-500 dark:text-slate-400 transition hover:bg-stone-200 dark:hover:bg-slate-800 hover:text-stone-800 dark:hover:text-stone-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
            onClick={() => handleDismiss()}
          >
            <X className="size-5" />
          </button>
        </div>

        {/* Filter Tabs */}
        <div
          role="tablist"
          className="flex border-b border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-2"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "all"}
            data-testid="mobile-review-tab-all"
            className={cn(
              "flex min-h-[44px] flex-1 items-center justify-center gap-1.5 border-b-2 text-xs font-semibold transition focus:outline-none",
              activeTab === "all"
                ? "border-stone-900 text-stone-900 dark:border-stone-100 dark:text-stone-100"
                : "border-transparent text-stone-500 hover:text-stone-700 dark:text-slate-400 dark:hover:text-slate-200",
            )}
            onClick={() => setActiveTab("all")}
          >
            <span>All</span>
            <span className="rounded-full bg-stone-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px]">
              {totalCount}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "comments"}
            data-testid="mobile-review-tab-comments"
            className={cn(
              "flex min-h-[44px] flex-1 items-center justify-center gap-1.5 border-b-2 text-xs font-semibold transition focus:outline-none",
              activeTab === "comments"
                ? "border-stone-900 text-stone-900 dark:border-stone-100 dark:text-stone-100"
                : "border-transparent text-stone-500 hover:text-stone-700 dark:text-slate-400 dark:hover:text-slate-200",
            )}
            onClick={() => setActiveTab("comments")}
          >
            <MessageSquare className="size-3.5" />
            <span>Comments</span>
            <span className="rounded-full bg-stone-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px]">
              {totalCommentCount}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "suggestions"}
            data-testid="mobile-review-tab-suggestions"
            className={cn(
              "flex min-h-[44px] flex-1 items-center justify-center gap-1.5 border-b-2 text-xs font-semibold transition focus:outline-none",
              activeTab === "suggestions"
                ? "border-stone-900 text-stone-900 dark:border-stone-100 dark:text-stone-100"
                : "border-transparent text-stone-500 hover:text-stone-700 dark:text-slate-400 dark:hover:text-slate-200",
            )}
            onClick={() => setActiveTab("suggestions")}
          >
            <Pencil className="size-3.5" />
            <span>Suggestions</span>
            <span className="rounded-full bg-stone-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px]">
              {totalSuggestionCount}
            </span>
          </button>
        </div>

        {/* Content list */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Active Draft Suggestion Input */}
          {draftSuggestion ? (
            <div className="rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold tracking-[0.08em] text-stone-500 dark:text-stone-400 uppercase">
                    {draftSuggestion.type === "replacement"
                      ? "Replacement suggestion"
                      : "Insertion suggestion"}
                  </div>
                  <div className="mt-1 text-sm leading-5 text-slate-700 dark:text-slate-300">
                    {draftSuggestion.sourceText || "Current cursor position"}
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="draft-suggestion-action-dismiss"
                  aria-label="Cancel suggestion"
                  className="flex size-8 shrink-0 items-center justify-center rounded-full text-stone-500 hover:bg-stone-100 dark:hover:bg-slate-700"
                  onClick={() => onCancelDraftSuggestion?.()}
                >
                  <X className="size-4" />
                </button>
              </div>
              <textarea
                ref={draftTextareaRef}
                data-testid="draft-suggestion-editor"
                value={draftSuggestion.text}
                rows={2}
                className="mt-3 min-h-16 w-full resize-y rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm leading-6 text-slate-800 dark:text-slate-200 outline-none transition focus:border-emerald-300 dark:focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 dark:focus:ring-emerald-900"
                placeholder={
                  draftSuggestion.type === "replacement"
                    ? "Replacement text"
                    : "Inserted text"
                }
                onChange={(event) =>
                  onDraftSuggestionTextChange?.(event.target.value)
                }
                onKeyDown={(event) => {
                  if (
                    (event.metaKey || event.ctrlKey) &&
                    event.key.toLowerCase() === "enter"
                  ) {
                    event.preventDefault();
                    onApplyDraftSuggestion?.();
                  }
                }}
              />
              <div className="mt-3 flex justify-end gap-2">
                <button
                  type="button"
                  data-testid="draft-suggestion-action-cancel"
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-lg px-3 text-sm font-medium text-stone-600 dark:text-stone-400 transition hover:bg-stone-100 dark:hover:bg-slate-700"
                  onClick={() => onCancelDraftSuggestion?.()}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="draft-suggestion-action-apply"
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-emerald-600 dark:bg-emerald-700 px-4 text-sm font-medium text-white transition hover:bg-emerald-700 dark:hover:bg-emerald-600 disabled:opacity-50"
                  disabled={!draftSuggestion.text}
                  onClick={() => onApplyDraftSuggestion?.()}
                >
                  <Check className="size-4" />
                  Suggest
                </button>
              </div>
            </div>
          ) : null}

          {/* Unified items */}
          {showSuggestions &&
            suggestions.map((suggestion) => {
              const isSelected = selectedChangeId === suggestion.changeId;
              const suggestionComments = suggestion.commentIds
                .map((commentId) => comments.get(commentId))
                .filter((comment): comment is CriticComment =>
                  Boolean(comment),
                );
              const suggestionCommentIds = new Set(
                suggestionComments.map((comment) => comment.id),
              );
              const normalizedSuggestionComments = suggestionComments.map(
                (comment) =>
                  comment.parentCommentId === suggestion.changeId ||
                  (comment.parentCommentId &&
                    suggestionCommentIds.has(comment.parentCommentId))
                    ? comment
                    : {
                        ...comment,
                        parentCommentId: suggestion.changeId,
                      },
              );
              const suggestionRootComment =
                getSuggestionRootComment(suggestion);
              const suggestionThreadComments = [
                suggestionRootComment,
                ...normalizedSuggestionComments,
              ];

              const renderCommentContent = ({
                comment,
                defaultContent,
              }: CommentContentRenderContext) =>
                comment.id === suggestion.changeId ? (
                  <SuggestionCommentContent suggestion={suggestion} />
                ) : (
                  defaultContent
                );

              const getCommentActions = ({
                comment,
                defaultActions,
              }: CommentActionsRenderContext): CommentActionDefinition[] =>
                comment.id === suggestion.changeId
                  ? [
                      {
                        key: "accept",
                        label: "Accept suggestion",
                        icon: <Check className="size-3.5" />,
                        compact: true,
                        onClick: (event) => {
                          event.stopPropagation();
                          onAcceptSuggestion(suggestion.changeId);
                        },
                      },
                      {
                        key: "reject",
                        label: "Reject suggestion",
                        tone: "danger",
                        icon: <X className="size-3.5" />,
                        compact: true,
                        onClick: (event) => {
                          event.stopPropagation();
                          onRejectSuggestion(suggestion.changeId);
                        },
                      },
                      {
                        key: "reply",
                        label: "Reply",
                        icon: <Reply className="size-3.5" />,
                        compact: true,
                        onClick: (event) => {
                          event.stopPropagation();
                          onReplySuggestion(suggestion.changeId);
                        },
                      },
                    ]
                  : defaultActions;

              return (
                <div
                  key={suggestion.changeId}
                  data-testid={`suggestion-thread-${suggestion.changeId}`}
                  className={cn(
                    "cursor-pointer rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-800 p-1 shadow-sm transition hover:border-stone-300 dark:hover:border-slate-700",
                    isSelected &&
                      "ring-2 ring-emerald-500/50 border-emerald-500 dark:border-emerald-500",
                  )}
                  onClick={() =>
                    handleItemNavigation(() =>
                      onFocusSuggestion(suggestion.changeId),
                    )
                  }
                >
                  <CommentEditorList
                    comments={suggestionThreadComments}
                    variant="rail"
                    selectedCommentId={
                      selectedCommentId ??
                      (isSelected ? suggestion.changeId : null)
                    }
                    onDeleteComment={onDeleteComment}
                    onUpdateComment={onUpdateComment}
                    onReplyComment={(commentId) => {
                      if (commentId === suggestion.changeId) {
                        onReplySuggestion(suggestion.changeId);
                        return;
                      }
                      onReplyComment(commentId);
                    }}
                    onSelectComment={(commentId) => {
                      if (commentId === suggestion.changeId) {
                        onFocusSuggestion(suggestion.changeId);
                        return;
                      }
                      onFocusComment(commentId);
                    }}
                    onFocusComment={(commentId) => {
                      if (commentId === suggestion.changeId) {
                        onFocusSuggestion(suggestion.changeId);
                        return;
                      }
                      onFocusComment(commentId);
                    }}
                    pendingFocusCommentId={pendingFocusCommentId}
                    newCommentDraftIds={newCommentDraftIds}
                    onAutoFocusComment={onAutoFocusComment}
                    renderCommentContent={renderCommentContent}
                    getCommentActions={getCommentActions}
                  />
                </div>
              );
            })}

          {showComments &&
            visibleCommentThreads.map((thread) => {
              const isSelected = selectedCommentId === thread.rootCommentId;

              return (
                <div
                  key={thread.key}
                  data-testid={`comment-thread-${thread.key}`}
                  className={cn(
                    "cursor-pointer rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-800 p-1 shadow-sm transition hover:border-stone-300 dark:hover:border-slate-700",
                    isSelected &&
                      "ring-2 ring-stone-500/50 border-stone-500 dark:border-stone-500",
                  )}
                  onClick={() =>
                    handleItemNavigation(() =>
                      onFocusComment(thread.rootCommentId),
                    )
                  }
                >
                  <CommentEditorList
                    comments={thread.visibleComments}
                    variant="rail"
                    selectedCommentId={selectedCommentId}
                    onDeleteComment={onDeleteComment}
                    onUpdateComment={onUpdateComment}
                    onReplyComment={onReplyComment}
                    onSelectComment={onFocusComment}
                    onFocusComment={onFocusComment}
                    pendingFocusCommentId={pendingFocusCommentId}
                    newCommentDraftIds={newCommentDraftIds}
                    onAutoFocusComment={onAutoFocusComment}
                  />
                </div>
              );
            })}

          {totalCount === 0 && !draftSuggestion ? (
            <div className="py-12 text-center text-sm text-stone-500 dark:text-slate-400">
              No comments or suggestions yet.
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
