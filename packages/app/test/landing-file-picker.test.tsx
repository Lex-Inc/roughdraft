import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { validateRelativeMarkdownPath } from "../src/LandingFilePicker";

describe("validateRelativeMarkdownPath", () => {
  it("accepts a nested relative markdown path", () => {
    expect(
      validateRelativeMarkdownPath("Hermes_CoS/v2/notes/plan with spaces.md"),
    ).toEqual({
      ok: true,
      path: "Hermes_CoS/v2/notes/plan with spaces.md",
    });
  });

  it.each([
    ["", "Enter a relative Markdown path."],
    ["/etc/passwd", "Use a path relative to the selected root."],
    ["C:/outside.md", "Use a path relative to the selected root."],
    ["../outside.md", "Parent-directory traversal is not allowed."],
    ["notes/../../outside.md", "Parent-directory traversal is not allowed."],
    ["notes\\..\\outside.md", "Backslash path separators are not allowed."],
    ["%2e%2e%2foutside.md", "Parent-directory traversal is not allowed."],
    ["notes/readme.txt", "Choose an existing Markdown document (.md)."],
  ])("rejects %s", (input, error) => {
    expect(validateRelativeMarkdownPath(input)).toEqual({ ok: false, error });
  });
});

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { LandingFilePicker } from "../src/LandingFilePicker";
import type { StorageBackend } from "../src/storage";

async function click(element: Element) {
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
  });
}

function getByTestId<T extends Element = HTMLElement>(
  scope: ParentNode,
  testId: string,
): T {
  const element = scope.querySelector<T>(`[data-testid="${testId}"]`);
  expect(element).not.toBeNull();
  return element as T;
}

describe("LandingFilePicker", () => {
  let container: HTMLDivElement;
  let root: Root;
  let backend: StorageBackend;

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    backend = {
      info: {
        kind: "local-files",
        label: "Local files",
        detail: "Markdown file on disk",
      },
      canManageProjects: true,
      getMarkdownFile: async () => ({ id: "file", title: "File", content: "" }),
      saveMarkdownFile: async () => undefined,
      saveAsset: async () => ({
        markdownPath: "",
        previewUrl: "",
        mimeType: "",
      }),
      resolveFileUrl: () => null,
      openProject: async () => undefined,
    };
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    document.body.innerHTML = "";
  });

  it("renders both roots and opens the selected root dialog", async () => {
    await act(async () => {
      root.render(<LandingFilePicker backend={backend} />);
      await Promise.resolve();
    });

    expect(
      container.querySelector('[data-testid="landing-file-picker"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-testid="landing-root-projects"]')
        ?.textContent,
    ).toBe("Projects");
    expect(
      container.querySelector('[data-testid="landing-root-work"]')?.textContent,
    ).toBe("Work");

    await click(getByTestId(container, "landing-root-projects"));

    expect(
      document.body.querySelector('[data-testid="landing-path-dialog"]'),
    ).not.toBeNull();
    expect(document.body.textContent).toContain("Path relative to Projects");
    expect(
      document.body.querySelector('[data-testid="landing-path-input"]'),
    ).not.toBeNull();
  });

  it("keeps the dialog open and reports invalid input", async () => {
    await act(async () => {
      root.render(<LandingFilePicker backend={backend} />);
      await Promise.resolve();
    });
    await click(getByTestId(container, "landing-root-work"));

    await click(getByTestId(document.body, "landing-path-submit"));

    expect(
      document.body.querySelector('[data-testid="landing-path-dialog"]'),
    ).not.toBeNull();
    expect(
      document.body.querySelector('[data-testid="landing-path-error"]')
        ?.textContent,
    ).toBe("Enter a relative Markdown path.");
  });

  it("validates the selected root before navigating to the document", async () => {
    const openProject = vi.fn().mockResolvedValue(undefined);
    const getMarkdownFile = vi.fn().mockResolvedValue({
      id: "file",
      title: "File",
      content: "",
    });
    backend = { ...backend, openProject, getMarkdownFile };

    await act(async () => {
      root.render(<LandingFilePicker backend={backend} />);
      await Promise.resolve();
    });
    await click(getByTestId(container, "landing-root-projects"));

    const input = document.body.querySelector(
      '[data-testid="landing-path-input"]',
    ) as HTMLInputElement;
    await act(async () => {
      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      valueSetter?.call(input, "Hermes_CoS/v2/notes/plan.md");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await Promise.resolve();
    });
    await click(getByTestId(document.body, "landing-path-submit"));

    expect(openProject).toHaveBeenCalledWith("/home/guid/CoS_brain/projects");
    expect(getMarkdownFile).toHaveBeenCalledWith("Hermes_CoS/v2/notes/plan.md");
  });
});

describe("LandingFilePicker CoS_Vault root", () => {
  it("lets the user select CoS_Vault and open the Terminal_Guidance plan", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const openProject = vi.fn().mockResolvedValue(undefined);
    const getMarkdownFile = vi.fn().mockResolvedValue({ id: "file", title: "File", content: "" });
    const backend = {
      info: { kind: "local-files", label: "Local files", detail: "Markdown file on disk" },
      canManageProjects: true,
      getMarkdownFile,
      saveMarkdownFile: async () => undefined,
      saveAsset: async () => ({ markdownPath: "", previewUrl: "", mimeType: "" }),
      resolveFileUrl: () => null,
      openProject,
    };
    try {
      await act(async () => {
        root.render(<LandingFilePicker backend={backend} />);
        await Promise.resolve();
      });

      await click(getByTestId(container, "landing-root-cos-vault"));

      const input = document.body.querySelector(
        '[data-testid="landing-path-input"]',
      ) as HTMLInputElement;
      await act(async () => {
        const valueSetter = Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )?.set;
        valueSetter?.call(
          input,
          "CoS_Vault/projects/Terminal_Guidance/terminal_guidance/plans/strategic_alignment_daily_driver_mvp.md",
        );
        input.dispatchEvent(new Event("input", { bubbles: true }));
        await Promise.resolve();
      });
      await click(getByTestId(document.body, "landing-path-submit"));

      expect(openProject).toHaveBeenCalledWith("/home/guid/CoS_Vault");
      expect(getMarkdownFile).toHaveBeenCalledWith(
        "projects/Terminal_Guidance/terminal_guidance/plans/strategic_alignment_daily_driver_mvp.md",
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
      document.body.innerHTML = "";
    }
  });
});
