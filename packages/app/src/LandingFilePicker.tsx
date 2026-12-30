import { useEffect, useRef, useState } from "react";
import { Button } from "./components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { Input } from "./components/ui/input";
import { joinPath } from "./app-navigation";
import { useBackOverlay } from "./overlay-history";
import type { StorageBackend } from "./storage";

export const LANDING_ROOTS = [
  { id: "projects", label: "Projects", path: "/home/guid/CoS_brain/projects" },
  { id: "work", label: "Work", path: "/home/guid/CoS_brain/work" },
  { id: "cos-vault", label: "CoS_Vault", path: "/home/guid/CoS_Vault" },
] as const;

type LandingRoot = (typeof LANDING_ROOTS)[number];

type ValidationResult =
  | { ok: true; path: string }
  | { ok: false; error: string };

function decodePath(value: string): string {
  let decoded = value;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const next = decodeURIComponent(decoded);
    if (next === decoded) return decoded;
    decoded = next;
  }
  return decoded;
}

export function validateRelativeMarkdownPath(value: string): ValidationResult {
  const input = value.trim();
  if (!input) {
    return { ok: false, error: "Enter a relative Markdown path." };
  }

  let path: string;
  try {
    path = decodePath(input);
  } catch {
    return { ok: false, error: "Enter a valid relative Markdown path." };
  }

  if (!path) {
    return { ok: false, error: "Enter a relative Markdown path." };
  }
  if (path.includes("\\")) {
    return {
      ok: false,
      error: "Backslash path separators are not allowed.",
    };
  }
  if (path.startsWith("/") || /^[A-Za-z]:\//.test(path)) {
    return { ok: false, error: "Use a path relative to the selected root." };
  }
  if (path.split("/").some((segment) => segment === "..")) {
    return {
      ok: false,
      error: "Parent-directory traversal is not allowed.",
    };
  }
  if (path.includes("\0")) {
    return { ok: false, error: "Enter a valid relative Markdown path." };
  }
  if (!/\.md$/i.test(path)) {
    return { ok: false, error: "Choose an existing Markdown document (.md)." };
  }

  return { ok: true, path };
}

export function LandingFilePicker({ backend }: { backend: StorageBackend }) {
  const [selectedRoot, setSelectedRoot] = useState<LandingRoot | null>(null);
  const [pathInput, setPathInput] = useState("");
  const [pathError, setPathError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const rootButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const closePathDialog = () => {
    setSelectedRoot(null);
    setPathError(null);
    window.setTimeout(() => {
      if (selectedRoot) rootButtonRefs.current[selectedRoot.id]?.focus();
    }, 0);
  };

  useBackOverlay({
    id: "landing-file-picker-path-dialog",
    type: "modal-popover",
    isOpen: selectedRoot !== null,
    onClose: closePathDialog,
  });

  useEffect(() => {
    if (selectedRoot) return;
    setPathInput("");
  }, [selectedRoot]);

  const openRoot = (root: LandingRoot) => {
    setSelectedRoot(root);
    setPathInput("");
    setPathError(null);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedRoot) return;

    const validation = validateRelativeMarkdownPath(pathInput);
    if (!validation.ok) {
      setPathError(validation.error);
      return;
    }
    const documentPath =
      selectedRoot.id === "cos-vault"
        ? validation.path.replace(/^CoS_Vault\//, "")
        : validation.path;

    setIsSubmitting(true);
    setPathError(null);
    try {
      await backend.openProject(selectedRoot.path);
      await backend.getMarkdownFile(documentPath);

      const documentUrl = new URL("/", window.location.origin);
      documentUrl.searchParams.set(
        "path",
        joinPath(selectedRoot.path, documentPath),
      );
      window.location.assign(`${documentUrl.pathname}${documentUrl.search}`);
    } catch (error) {
      console.error("Failed to open selected Roughdraft document:", error);
      setPathError(
        "Could not open that Markdown document. Check the path and try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main
      className="flex min-h-screen items-center justify-center bg-[#FCFCFC] px-5 py-10 text-slate-950 dark:bg-background dark:text-slate-50"
      data-testid="landing-file-picker"
    >
      <section className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-card sm:p-8">
        <p className="text-sm font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          Roughdraft
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
          Open a Markdown document
        </h1>
        <p className="mt-3 text-base leading-7 text-muted-foreground">
          Choose a workspace root, then paste the document path relative to it.
        </p>

        <div className="mt-8 grid gap-3 sm:grid-cols-2">
          {LANDING_ROOTS.map((root) => (
            <Button
              className="h-14 justify-start px-5 text-base"
              data-testid={`landing-root-${root.id}`}
              key={root.id}
              onClick={() => openRoot(root)}
              ref={(element) => {
                rootButtonRefs.current[root.id] = element;
              }}
              type="button"
              variant="outline"
            >
              {root.label}
            </Button>
          ))}
        </div>
      </section>

      <Dialog
        open={selectedRoot !== null}
        onOpenChange={(open) => {
          if (!open) closePathDialog();
        }}
      >
        <DialogContent className="max-w-md" data-testid="landing-path-dialog">
          <form onSubmit={handleSubmit}>
            <DialogHeader>
              <DialogTitle>Open from {selectedRoot?.label}</DialogTitle>
              <DialogDescription>
                Paste the path relative to {selectedRoot?.label}. Only an
                existing Markdown document in that workspace can be opened.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-4 space-y-2">
              <label
                className="text-sm font-medium"
                htmlFor="landing-path-input"
              >
                Path relative to {selectedRoot?.label}
              </label>
              <Input
                aria-describedby={pathError ? "landing-path-error" : undefined}
                aria-invalid={pathError ? true : undefined}
                autoFocus
                data-testid="landing-path-input"
                id="landing-path-input"
                onChange={(event) => {
                  setPathInput(event.target.value);
                  if (pathError) setPathError(null);
                }}
                placeholder={`Paste the path relative to ${selectedRoot?.label}`}
                value={pathInput}
              />
              {pathError ? (
                <p
                  className="text-sm text-destructive"
                  data-testid="landing-path-error"
                  id="landing-path-error"
                  role="alert"
                >
                  {pathError}
                </p>
              ) : null}
            </div>
            <DialogFooter className="mt-6">
              <Button
                data-testid="landing-path-cancel"
                disabled={isSubmitting}
                onClick={closePathDialog}
                type="button"
                variant="outline"
              >
                Cancel
              </Button>
              <Button
                data-testid="landing-path-submit"
                disabled={isSubmitting}
                type="submit"
              >
                {isSubmitting ? "Opening…" : "Open document"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </main>
  );
}
