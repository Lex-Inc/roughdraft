import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// @ts-expect-error react act flag
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import { Editor } from "@tiptap/core";
import { EditorContextMenu } from "../src/EditorContextMenu";
import { createEditorExtensions } from "../src/editor-extensions";
import type { StorageBackend } from "../src/storage";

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

function findFirstTextNode(node: Node | null): Text | null {
  if (!node) return null;
  if (node.nodeType === Node.TEXT_NODE) return node as Text;
  for (const child of node.childNodes) {
    const textNode = findFirstTextNode(child);
    if (textNode) return textNode;
  }
  return null;
}

describe("EditorContextMenu - Mobile Touch Selection Toolbar", () => {
  let container: HTMLDivElement;
  let root: Root;
  let editor: Editor;

  beforeEach(async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    const editorElement = document.createElement("div");
    editor = new Editor({
      element: editorElement,
      extensions: createEditorExtensions(""),
      content: "<p>Hello mobile touch selection world</p>",
    });

    // Mock getBoundingClientRect
    editorElement.getBoundingClientRect = () =>
      ({
        top: 100,
        left: 100,
        bottom: 200,
        right: 400,
        width: 300,
        height: 100,
        x: 100,
        y: 100,
        toJSON: () => {},
      }) as DOMRect;

    Object.defineProperty(Range.prototype, "getBoundingClientRect", {
      configurable: true,
      value() {
        return {
          x: 110,
          y: 110,
          left: 110,
          top: 110,
          width: 70,
          height: 20,
          right: 180,
          bottom: 130,
          toJSON: () => {},
        };
      },
    });

    Object.defineProperty(Range.prototype, "getClientRects", {
      configurable: true,
      value() {
        return [
          {
            x: 110,
            y: 110,
            left: 110,
            top: 110,
            width: 70,
            height: 20,
            right: 180,
            bottom: 130,
            toJSON: () => {},
          },
        ];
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
        return [
          {
            x: 110,
            y: 110,
            left: 110,
            top: 110,
            width: 70,
            height: 20,
            right: 180,
            bottom: 130,
            toJSON: () => {},
          },
        ];
      },
    });
  });

  afterEach(async () => {
    editor.destroy();
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  function selectTextInEditor(from: number, to: number) {
    editor.commands.focus();
    editor.commands.setTextSelection({ from, to });

    // Mock window selection
    const range = document.createRange();
    const pmNode = findFirstTextNode(editor.view.dom);
    if (pmNode?.nodeType === Node.TEXT_NODE) {
      range.setStart(pmNode, 0);
      range.setEnd(pmNode, Math.min(5, pmNode.textContent?.length ?? 0));
    }

    const sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }

  it("renders mobile-selection-toolbar when isMobile={true} and text is selected", async () => {
    const onAddComment = vi.fn();
    const onSuggestInsertion = vi.fn();
    const onSuggestDeletion = vi.fn();
    const onSuggestReplacement = vi.fn();
    const onHighlight = vi.fn();

    await act(async () => {
      root.render(
        <EditorContextMenu
          editor={editor}
          backend={createMockBackend()}
          isMobile={true}
          onAddComment={onAddComment}
          onSuggestInsertion={onSuggestInsertion}
          onSuggestDeletion={onSuggestDeletion}
          onSuggestReplacement={onSuggestReplacement}
          onHighlight={onHighlight}
        >
          <div
            ref={(node) => {
              if (node) node.appendChild(editor.view.dom);
            }}
          />
        </EditorContextMenu>,
      );
    });

    // Trigger selection
    await act(async () => {
      selectTextInEditor(1, 6);
      editor.emit("selectionUpdate");
    });

    // Wait for requestAnimationFrame in EditorContextMenu
    await act(async () => {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
    });

    // In mobile mode, mobile toolbar should be visible
    const toolbar = getByTestId(document.body, "mobile-selection-toolbar");
    expect(toolbar).toBeDefined();
    expect(toolbar.parentElement).toBe(document.body);
    expect(toolbar.className).toContain("fixed");
    expect((toolbar as HTMLElement).style.bottom).toBe(
      "var(--keyboard-inset-bottom, 0px)",
    );

    // Desktop selection-menu should NOT be rendered
    expect(queryByTestId(container, "selection-menu")).toBeNull();

    // Verify all 5 CriticMarkup actions exist
    expect(
      getByTestId(document.body, "mobile-selection-action-comment"),
    ).toBeDefined();
    expect(
      getByTestId(document.body, "mobile-selection-action-insert"),
    ).toBeDefined();
    expect(
      getByTestId(document.body, "mobile-selection-action-delete"),
    ).toBeDefined();
    expect(
      getByTestId(document.body, "mobile-selection-action-replace"),
    ).toBeDefined();
    expect(
      getByTestId(document.body, "mobile-selection-action-highlight"),
    ).toBeDefined();
  });

  it("all mobile selection toolbar buttons have minimum 44px touch targets", async () => {
    await act(async () => {
      root.render(
        <EditorContextMenu
          editor={editor}
          backend={createMockBackend()}
          isMobile={true}
          onAddComment={vi.fn()}
          onSuggestInsertion={vi.fn()}
          onSuggestDeletion={vi.fn()}
          onSuggestReplacement={vi.fn()}
          onHighlight={vi.fn()}
        >
          <div
            ref={(node) => {
              if (node) node.appendChild(editor.view.dom);
            }}
          />
        </EditorContextMenu>,
      );
    });

    await act(async () => {
      selectTextInEditor(1, 6);
      editor.emit("selectionUpdate");
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
    });

    const toolbar = getByTestId(document.body, "mobile-selection-toolbar");
    const actionTestIds = [
      "mobile-selection-action-comment",
      "mobile-selection-action-insert",
      "mobile-selection-action-delete",
      "mobile-selection-action-replace",
      "mobile-selection-action-highlight",
    ];

    for (const testId of actionTestIds) {
      const button = getByTestId(toolbar, testId);
      expect(button.className).toContain("min-h-[44px]");
      expect(button.className).toContain("min-w-[44px]");
    }
  });

  it("toolbar prevents selection clearing on tap via pointerDown default prevention", async () => {
    await act(async () => {
      root.render(
        <EditorContextMenu
          editor={editor}
          backend={createMockBackend()}
          isMobile={true}
          onAddComment={vi.fn()}
          onSuggestInsertion={vi.fn()}
          onSuggestDeletion={vi.fn()}
          onSuggestReplacement={vi.fn()}
          onHighlight={vi.fn()}
        >
          <div
            ref={(node) => {
              if (node) node.appendChild(editor.view.dom);
            }}
          />
        </EditorContextMenu>,
      );
    });

    await act(async () => {
      selectTextInEditor(1, 6);
      editor.emit("selectionUpdate");
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
    });

    const commentButton = getByTestId(
      document.body,
      "mobile-selection-action-comment",
    );

    // Dispatch pointerdown event and verify defaultPrevented
    const pointerEvent = new PointerEvent("pointerdown", {
      bubbles: true,
      cancelable: true,
    });
    commentButton.dispatchEvent(pointerEvent);
    expect(pointerEvent.defaultPrevented).toBe(true);

    const mouseEvent = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
    });
    commentButton.dispatchEvent(mouseEvent);
    expect(mouseEvent.defaultPrevented).toBe(true);
  });

  it("toolbar action buttons trigger appropriate callbacks", async () => {
    const onAddComment = vi.fn();
    const onSuggestInsertion = vi.fn();
    const onSuggestDeletion = vi.fn();
    const onSuggestReplacement = vi.fn();
    const onHighlight = vi.fn();

    await act(async () => {
      root.render(
        <EditorContextMenu
          editor={editor}
          backend={createMockBackend()}
          isMobile={true}
          onAddComment={onAddComment}
          onSuggestInsertion={onSuggestInsertion}
          onSuggestDeletion={onSuggestDeletion}
          onSuggestReplacement={onSuggestReplacement}
          onHighlight={onHighlight}
        >
          <div
            ref={(node) => {
              if (node) node.appendChild(editor.view.dom);
            }}
          />
        </EditorContextMenu>,
      );
    });

    await act(async () => {
      selectTextInEditor(1, 6);
      editor.emit("selectionUpdate");
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
    });

    await click(getByTestId(document.body, "mobile-selection-action-comment"));
    expect(onAddComment).toHaveBeenCalledTimes(1);

    await act(async () => {
      selectTextInEditor(1, 6);
      editor.emit("selectionUpdate");
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
    });
    await click(getByTestId(document.body, "mobile-selection-action-insert"));
    expect(onSuggestInsertion).toHaveBeenCalledTimes(1);

    await act(async () => {
      selectTextInEditor(1, 6);
      editor.emit("selectionUpdate");
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
    });
    await click(getByTestId(document.body, "mobile-selection-action-delete"));
    expect(onSuggestDeletion).toHaveBeenCalledTimes(1);

    await act(async () => {
      selectTextInEditor(1, 6);
      editor.emit("selectionUpdate");
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
    });
    await click(getByTestId(document.body, "mobile-selection-action-replace"));
    expect(onSuggestReplacement).toHaveBeenCalledTimes(1);

    await act(async () => {
      selectTextInEditor(1, 6);
      editor.emit("selectionUpdate");
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
    });
    await click(
      getByTestId(document.body, "mobile-selection-action-highlight"),
    );
    expect(onHighlight).toHaveBeenCalledTimes(1);
  });

  it("renders suggestion accept and reject actions and removes the portal after selection collapse", async () => {
    await act(async () => {
      root.render(
        <EditorContextMenu
          editor={editor}
          backend={createMockBackend()}
          isMobile={true}
          onAddComment={vi.fn()}
          onSuggestInsertion={vi.fn()}
          onSuggestDeletion={vi.fn()}
          onSuggestReplacement={vi.fn()}
          onHighlight={vi.fn()}
        >
          <div
            ref={(node) => {
              if (node) node.appendChild(editor.view.dom);
            }}
          />
        </EditorContextMenu>,
      );
      editor.commands.setContent(
        '<p><span data-critic-change-kind="addition" data-critic-change-id="s1" data-critic-change-at="2026-01-01T00:00:00.000Z">new suggested text</span></p>',
      );
      await Promise.resolve();
    });

    await act(async () => {
      selectTextInEditor(1, 6);
      editor.emit("selectionUpdate");
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
    });

    expect(
      getByTestId(document.body, "mobile-selection-action-accept"),
    ).toBeDefined();
    expect(
      getByTestId(document.body, "mobile-selection-action-reject"),
    ).toBeDefined();

    await click(getByTestId(document.body, "mobile-selection-action-accept"));
    expect(editor.getHTML()).not.toContain("data-critic-change-id");

    await act(async () => {
      editor.commands.setContent(
        '<p><span data-critic-change-kind="addition" data-critic-change-id="s1" data-critic-change-at="2026-01-01T00:00:00.000Z">new suggested text</span></p>',
      );
      selectTextInEditor(1, 6);
      editor.emit("selectionUpdate");
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
    });
    await click(getByTestId(document.body, "mobile-selection-action-reject"));
    expect(editor.getHTML()).not.toContain("data-critic-change-id");

    await act(async () => {
      editor.commands.setTextSelection(1);
      editor.emit("selectionUpdate");
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
    });
    expect(queryByTestId(document.body, "mobile-selection-toolbar")).toBeNull();
  });

  it("renders desktop selection-menu when isMobile={false}", async () => {
    await act(async () => {
      root.render(
        <EditorContextMenu
          editor={editor}
          backend={createMockBackend()}
          isMobile={false}
          onAddComment={vi.fn()}
        >
          <div
            ref={(node) => {
              if (node) node.appendChild(editor.view.dom);
            }}
          />
        </EditorContextMenu>,
      );
    });

    await act(async () => {
      selectTextInEditor(1, 6);
      editor.emit("selectionUpdate");
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
    });

    expect(getByTestId(container, "selection-menu")).toBeDefined();
    expect(queryByTestId(container, "mobile-selection-toolbar")).toBeNull();
  });
});
