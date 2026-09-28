import {
  AlertTriangle,
  Check,
  CheckCheck,
  Loader2,
  MessageSquare,
  Pencil,
  X,
} from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Button } from "./components/ui/button";
import { Textarea } from "./components/ui/textarea";
import type { DiskChangeState, DocumentSaveState } from "./DocumentWorkspace";
import { cn } from "./lib/utils";
import { ensureElementVisible } from "./mobile-viewport";
import { useBackOverlay } from "./overlay-history";
import { RobotsHighFiveToy } from "./RobotsHighFiveToy";
import type { CompleteReviewOptions } from "./storage";

export interface MobileReviewCompletionSheetProps {
  isOpen: boolean;
  onClose: () => void;
  reviewHandoffState:
    | "idle"
    | "notifying"
    | "notified"
    | "undelivered"
    | "error";
  reviewCompleteTitle: string;
  onCompleteReview: (options?: CompleteReviewOptions) => Promise<void>;
  commentCount: number;
  suggestionCount: number;
  saveState: DocumentSaveState;
  diskChangeState: DiskChangeState;
  activeDocumentPath: string | null;
  documentFilenameLabel: string;
  saveError?: string | null;
  onCopyMessage?: (message: string) => void;
}

export function MobileReviewCompletionSheet({
  isOpen,
  onClose,
  reviewHandoffState,
  reviewCompleteTitle,
  onCompleteReview,
  commentCount,
  suggestionCount,
  saveState,
  diskChangeState,
  activeDocumentPath,
  documentFilenameLabel,
  saveError = null,
  onCopyMessage,
}: MobileReviewCompletionSheetProps) {
  const [overallComment, setOverallComment] = useState("");
  const [isClosing, setIsClosing] = useState(false);
  const [copiedMessage, setCopiedMessage] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const closingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Android back-button precedence: Level 1 (highest priority: 30)
  useBackOverlay({
    id: "mobile-review-completion-sheet",
    type: "completion-sheet",
    isOpen,
    onClose: () => handleAnimateClose(),
  });

  const handleAnimateClose = () => {
    if (isClosing) return;
    setIsClosing(true);
    closingTimeoutRef.current = setTimeout(() => {
      setIsClosing(false);
      onClose();
    }, 200);
  };

  useEffect(() => {
    return () => {
      if (closingTimeoutRef.current) {
        clearTimeout(closingTimeoutRef.current);
      }
    };
  }, []);

  if (!isOpen && !isClosing) return null;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (reviewHandoffState === "notifying") return;

    const trimmed = overallComment.trim();
    await onCompleteReview(trimmed ? { overallComment: trimmed } : undefined);
  };

  const copyMessage = `I've finished reviewing ${
    activeDocumentPath ?? documentFilenameLabel
  } in Roughdraft.`;

  const handleCopy = () => {
    if (onCopyMessage) {
      onCopyMessage(copyMessage);
    } else if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(copyMessage);
    }
    setCopiedMessage(true);
    setTimeout(() => setCopiedMessage(false), 2000);
  };

  return (
    <div
      data-testid="mobile-review-completion-sheet"
      className={cn(
        "fixed inset-0 z-50 flex flex-col justify-end bg-black/40 backdrop-blur-[2px] transition-opacity duration-200",
        isClosing && "opacity-0 pointer-events-none",
      )}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleAnimateClose();
        }
      }}
    >
      <div
        className={cn(
          "w-full rounded-t-2xl border-t border-[#E9E9E8] dark:border-slate-800 bg-white dark:bg-card shadow-2xl transition-transform duration-200 ease-out flex flex-col",
          isClosing ? "translate-y-full" : "translate-y-0",
        )}
        style={{
          bottom: "var(--keyboard-inset-bottom, 0px)",
          maxHeight: "calc(var(--visual-viewport-height, 100dvh) - 1.5rem)",
          paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 1rem)",
        }}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[#E9E9E8] dark:border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <CheckCheck className="size-5 text-emerald-600 dark:text-emerald-400" />
            <span className="text-base font-bold text-slate-900 dark:text-slate-100">
              {reviewHandoffState === "idle"
                ? "Complete Review"
                : reviewHandoffState === "notified"
                  ? reviewCompleteTitle
                  : "Review Status"}
            </span>
          </div>
          <button
            type="button"
            data-testid="mobile-review-completion-close"
            aria-label="Close completion sheet"
            className="flex size-9 items-center justify-center rounded-full text-stone-500 hover:bg-stone-100 dark:text-slate-400 dark:hover:bg-slate-800"
            onClick={handleAnimateClose}
          >
            <X className="size-5" />
          </button>
        </div>

        {/* Body content */}
        <div className="overflow-y-auto px-4 py-3.5 space-y-4">
          {reviewHandoffState === "idle" ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Summary Cards */}
              <div className="grid grid-cols-2 gap-2.5">
                <div
                  data-testid="mobile-review-summary-comments"
                  className="flex items-center gap-2 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 p-3"
                >
                  <MessageSquare className="size-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <div>
                    <div className="text-xs text-blue-700 dark:text-blue-300 font-medium">
                      Comments
                    </div>
                    <div className="text-sm font-bold text-blue-950 dark:text-blue-100">
                      {commentCount}{" "}
                      {commentCount === 1 ? "comment" : "comments"}
                    </div>
                  </div>
                </div>

                <div
                  data-testid="mobile-review-summary-suggestions"
                  className="flex items-center gap-2 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900/50 p-3"
                >
                  <Pencil className="size-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <div>
                    <div className="text-xs text-amber-700 dark:text-amber-300 font-medium">
                      Suggestions
                    </div>
                    <div className="text-sm font-bold text-amber-950 dark:text-amber-100">
                      {suggestionCount}{" "}
                      {suggestionCount === 1 ? "suggestion" : "suggestions"}
                    </div>
                  </div>
                </div>
              </div>

              {/* Save error warning */}
              {saveError ? (
                <div
                  data-testid="mobile-review-completion-save-error"
                  className="flex items-start gap-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 p-3 text-red-900 dark:text-red-200 text-xs"
                >
                  <AlertTriangle className="size-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">Save failed: </span>
                    {saveError}. Please ensure edits are saved to disk before
                    handing off.
                  </div>
                </div>
              ) : null}

              {/* Overall comment textarea */}
              <div className="space-y-1.5">
                <label
                  htmlFor="mobile-review-overall-comment"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Overall feedback (optional)
                </label>
                <Textarea
                  id="mobile-review-overall-comment"
                  ref={textareaRef}
                  data-testid="mobile-review-completion-comment"
                  aria-label="Overall feedback"
                  placeholder="Leave overall instructions or feedback for your coding agent..."
                  value={overallComment}
                  onChange={(e) => setOverallComment(e.target.value)}
                  onFocus={() => ensureElementVisible(textareaRef.current)}
                  maxLength={4000}
                  rows={3}
                  className="min-h-[80px] resize-none rounded-xl"
                />
              </div>

              {/* Action buttons */}
              <div className="flex gap-2 pt-1">
                <Button
                  type="button"
                  data-testid="mobile-review-completion-cancel"
                  variant="outline"
                  size="lg"
                  className="flex-1 rounded-xl min-h-[44px]"
                  onClick={handleAnimateClose}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  data-testid="mobile-review-completion-submit"
                  size="lg"
                  className="flex-1 rounded-xl bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 font-bold min-h-[44px]"
                  disabled={
                    Boolean(saveError) ||
                    saveState === "error" ||
                    diskChangeState !== "clean"
                  }
                >
                  <CheckCheck className="size-4" />
                  Submit review
                </Button>
              </div>
            </form>
          ) : reviewHandoffState === "notifying" ? (
            <div className="flex flex-col items-center justify-center py-8 space-y-3">
              <Loader2 className="size-8 animate-spin text-slate-700 dark:text-slate-300" />
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Submitting review and notifying agent...
              </div>
            </div>
          ) : reviewHandoffState === "notified" ? (
            <div
              data-testid="mobile-review-completion-delivered"
              className="space-y-4"
            >
              <div className="flex h-32 items-center justify-center overflow-hidden">
                <RobotsHighFiveToy />
              </div>
              <div
                data-testid="mobile-review-completion-status"
                className="space-y-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/50 p-4"
              >
                <div className="text-sm font-bold text-emerald-950 dark:text-emerald-100">
                  {reviewCompleteTitle}
                </div>
                <p className="text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed">
                  Your agent is now working in the background on this. If our
                  signal didn't make it, you can copy the handoff line below.
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  data-testid="mobile-review-completion-copy-message"
                  variant="outline"
                  size="lg"
                  className="flex-1 rounded-xl min-h-[44px] gap-1.5"
                  onClick={handleCopy}
                >
                  {copiedMessage ? (
                    <Check className="size-4 text-emerald-600" />
                  ) : null}
                  {copiedMessage ? "Copied!" : "Copy message line"}
                </Button>
                <Button
                  type="button"
                  data-testid="mobile-review-completion-done"
                  size="lg"
                  className="rounded-xl min-h-[44px]"
                  onClick={handleAnimateClose}
                >
                  Done
                </Button>
              </div>
            </div>
          ) : reviewHandoffState === "undelivered" ? (
            <div
              data-testid="mobile-review-completion-undelivered"
              className="space-y-4"
            >
              <div
                data-testid="mobile-review-completion-status"
                className="flex items-start gap-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 p-4"
              >
                <AlertTriangle className="size-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-sm font-bold text-amber-950 dark:text-amber-100">
                    No agent is watching now
                  </div>
                  <p className="mt-1 text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                    The handoff was not delivered because no active watcher is
                    connected. You can copy the handoff line below to send to
                    your agent manually.
                  </p>
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  data-testid="mobile-review-completion-copy-message"
                  variant="outline"
                  size="lg"
                  className="flex-1 rounded-xl min-h-[44px] gap-1.5"
                  onClick={handleCopy}
                >
                  {copiedMessage ? (
                    <Check className="size-4 text-amber-600" />
                  ) : null}
                  {copiedMessage ? "Copied!" : "Copy message line"}
                </Button>
                <Button
                  type="button"
                  size="lg"
                  className="rounded-xl min-h-[44px]"
                  onClick={handleAnimateClose}
                >
                  Close
                </Button>
              </div>
            </div>
          ) : (
            <div
              data-testid="mobile-review-completion-error"
              className="space-y-4"
            >
              <div
                data-testid="mobile-review-completion-status"
                className="flex items-start gap-3 rounded-xl bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 p-4"
              >
                <AlertTriangle className="size-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-sm font-bold text-red-950 dark:text-red-100">
                    Could not notify agent
                  </div>
                  <p className="mt-1 text-xs text-red-800 dark:text-red-300 leading-relaxed">
                    Roughdraft could not send the handoff. Check that the local
                    server is still running.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                size="lg"
                className="w-full rounded-xl min-h-[44px]"
                onClick={handleAnimateClose}
              >
                Close
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
