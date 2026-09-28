import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// @ts-expect-error react act flag
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import { PageCard } from "../src/PageCard";
import type { StorageBackend } from "../src/storage";

function createDomRect({
  left = 0,
  top = 0,
  width = 120,
  height = 24,
}: {
  left?: number;
  top?: number;
  width?: number;
  height?: number;
} = {}) {
  return {
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON() {
      return this;
    },
  } as DOMRect;
}

function createMockBackend(): StorageBackend {
  return {
    info: {
      kind: "local-storage",
      label: "Mock storage",
      detail: "Testing",
    },
    canManageProjects: true,
    async getPage(id) {
      return { id, title: id, content: "" };
    },
    async getMarkdownFile(path) {
      return { id: path, title: path, content: "" };
    },
    async savePage() {},
    async saveMarkdownFile() {},
    async createPage(title = "Untitled", content = "") {
      return { id: title, title, content };
    },
    async deletePage() {},
    async saveAsset(file) {
      return {
        markdownPath: file.name,
        previewUrl: `file://${file.name}`,
        mimeType: file.type || "application/octet-stream",
      };
    },
    resolveFileUrl(path) {
      return `file://${path}`;
    },
    async listDirectories() {
      return { path: ".", parentPath: null, directories: [] };
    },
    async listFileSystem() {
      return {
        path: ".",
        displayPath: ".",
        parentPath: null,
        directories: [],
        files: [],
      };
    },
    async listProjectTree() {
      return { paths: [] };
    },
    async openProject() {},
    async createProject() {},
  };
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

async function click(element: Element) {
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
  });
}

describe("PageCard Mobile Review Integration", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function getBoundingClientRect() {
        return createDomRect({
          top: 0,
          left: 0,
          width: 800,
          height: 600,
        });
      },
    );

    Object.defineProperty(Range.prototype, "getBoundingClientRect", {
      configurable: true,
      value() {
        return createDomRect({
          width: 80,
          height: 20,
        });
      },
    });

    Object.defineProperty(Range.prototype, "getClientRects", {
      configurable: true,
      value() {
        return [createDomRect({ width: 80, height: 20 })];
      },
    });

    Object.defineProperty(HTMLElement.prototype, "getClientRects", {
      configurable: true,
      value() {
        return [this.getBoundingClientRect()];
      },
    });

    Object.defineProperty(Text.prototype, "getClientRects", {
      configurable: true,
      value() {
        return [createDomRect({ width: 80, height: 20 })];
      },
    });

    if (!("ResizeObserver" in globalThis)) {
      Object.defineProperty(globalThis, "ResizeObserver", {
        configurable: true,
        value: class ResizeObserver {
          observe() {}
          unobserve() {}
          disconnect() {}
        },
      });
    }
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it("integrates MobileReviewBadge and MobileReviewDrawer with CriticMarkup content", async () => {
    const markdownContent = [
      "Here is a paragraph with {==highlighted text==}{>>This is a review comment<<}{#c1}.",
      "",
      "And here is an insertion: {++inserted content++}{#s1}.",
      "",
      "And here is a deletion: {--deleted content--}{#s2}.",
      "",
      "And here is a replacement: {~~old words~>new words~~}{#s3}.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    authorType: user",
      "    createdAt: '2026-09-27T12:00:00.000Z'",
      "suggestions:",
      "  s1:",
      "    authorType: user",
      "    createdAt: '2026-09-27T12:01:00.000Z'",
      "  s2:",
      "    authorType: user",
      "    createdAt: '2026-09-27T12:02:00.000Z'",
      "  s3:",
      "    authorType: user",
      "    createdAt: '2026-09-27T12:03:00.000Z'",
    ].join("\n");

    await act(async () => {
      root.render(
        <PageCard
          page={{
            id: "doc-mobile-test",
            title: "Doc Mobile Test",
            content: markdownContent,
          }}
          activeDocumentPath="doc-mobile-test.md"
          selected={true}
          backend={createMockBackend()}
          editorViewMode="rich-text"
          interactionMode="editing"
          onSave={vi.fn()}
          onSaveStateChange={vi.fn()}
        />,
      );
    });

    await act(async () => {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
      await Promise.resolve();
    });

    // Badge should render with counts
    const badge = getByTestId(container, "mobile-review-badge");
    expect(badge).toBeDefined();
    expect(badge.textContent).toContain("Comments (1)");
    expect(badge.textContent).toContain("Suggestions (3)");

    // Tapping badge opens MobileReviewDrawer
    await click(badge);

    const drawer = getByTestId(container, "mobile-review-drawer");
    expect(drawer).toBeDefined();

    // Verify filter tabs exist
    expect(getByTestId(container, "mobile-review-tab-all")).toBeDefined();
    expect(getByTestId(container, "mobile-review-tab-comments")).toBeDefined();
    expect(
      getByTestId(container, "mobile-review-tab-suggestions"),
    ).toBeDefined();

    // Verify suggestions are listed
    expect(getByTestId(drawer, "suggestion-thread-s1")).toBeDefined();
    expect(getByTestId(drawer, "suggestion-thread-s2")).toBeDefined();
    expect(getByTestId(drawer, "suggestion-thread-s3")).toBeDefined();

    // Verify comment is listed
    expect(getByTestId(drawer, "comment-thread-c1")).toBeDefined();

    // Switch to Suggestions tab
    await click(getByTestId(container, "mobile-review-tab-suggestions"));
    expect(queryByTestId(drawer, "comment-thread-c1")).toBeNull();
    expect(getByTestId(drawer, "suggestion-thread-s1")).toBeDefined();

    // Switch to Comments tab
    await click(getByTestId(container, "mobile-review-tab-comments"));
    expect(getByTestId(drawer, "comment-thread-c1")).toBeDefined();
    expect(queryByTestId(drawer, "suggestion-thread-s1")).toBeNull();
  });
});
