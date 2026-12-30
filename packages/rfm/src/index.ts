export type RfmDiagnosticSeverity = "error" | "warning";

export interface RfmDiagnostic {
  severity: RfmDiagnosticSeverity;
  code: string;
  message: string;
  offset: number;
  line: number;
  column: number;
}

export interface RfmValidationSummary {
  comments: number;
  suggestions: number;
  legacyMetadata: number;
}

export interface RfmValidationResult {
  format: "roughdraft-flavored-markdown";
  version: "0.2";
  ok: boolean;
  diagnostics: RfmDiagnostic[];
  errors: RfmDiagnostic[];
  warnings: RfmDiagnostic[];
  summary: RfmValidationSummary;
}

export type RfmReviewItemKind = "comment" | "suggestion" | "reply";
export type RfmSuggestionKind = "addition" | "deletion" | "substitution";

export interface RfmReviewItem {
  id: string;
  kind: RfmReviewItemKind;
  suggestionKind?: RfmSuggestionKind;
  parentId: string | null;
  author: string | null;
  createdAt: string | null;
  status: string | null;
  text: string;
  originalText?: string;
  replacementText?: string;
  anchorText?: string;
  offset: number;
  endOffset: number;
  line: number;
  column: number;
}

export interface RfmReviewIndexSummary {
  comments: number;
  replies: number;
  suggestions: number;
  unresolved: number;
}

export interface RfmReviewIndex {
  format: "roughdraft-flavored-markdown";
  version: "0.2";
  items: RfmReviewItem[];
  diagnostics: RfmDiagnostic[];
  summary: RfmReviewIndexSummary;
}

export interface AppendRoughdraftReplyOptions {
  parentId: string;
  message: string;
  author?: string;
  at?: string;
  id?: string;
}

export interface AppendRoughdraftDocumentCommentOptions {
  message: string;
  author?: string;
  at?: string;
  id?: string;
}

export interface MarkRoughdraftResolvedOptions {
  targetId: string;
  summary?: string;
}

interface Metadata {
  attrs: Map<string, string>;
  kind: "canonical" | "legacy" | "reference";
  offset: number;
  endOffset: number;
}

const CRITICMARKUP_CLOSE_DELIMITER_PATTERN = /<<}|\+\+}|--}|~~}|==}/;

interface IdReference {
  id: string;
  kind: "comment" | "suggestion";
  offset: number;
}

interface ReplyReference {
  id: string;
  parentId: string;
  offset: number;
}

interface FenceState {
  marker: "`" | "~";
  length: number;
  maxIndent: number;
  /** Column where the list container's content starts, when the fence opened in a list item. */
  containerIndent?: number;
}

interface ParsedComment {
  content: string;
  metadata: Metadata | null;
  offset: number;
  markerEndOffset: number;
  endOffset: number;
}

interface ParsedSuggestion {
  suggestionKind: RfmSuggestionKind;
  text: string;
  originalText?: string;
  replacementText?: string;
  metadata: Metadata | null;
  offset: number;
  markerEndOffset: number;
  endOffset: number;
}

interface YamlMetadataEntry {
  body?: string;
  by?: string;
  at?: string;
  re?: string;
  status?: string;
  resolved?: string;
  [key: string]: unknown;
}

interface RoughdraftEndmatter {
  comments: Map<string, YamlMetadataEntry>;
  suggestions: Map<string, YamlMetadataEntry>;
  data: Record<string, unknown> | null;
  raw: string | null;
  offset: number | null;
  diagnostics: Array<{ code: string; message: string; offset: number }>;
}

const RFM_VERSION = "0.2" as const;
const requiredMetadataAttributes = ["id", "by", "at"] as const;
const dateTimePattern =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const attributeNamePattern = /^[A-Za-z][A-Za-z0-9_-]*$/;

export function validateRoughdraftMarkdown(
  markdown: string,
): RfmValidationResult {
  const lineStarts = createLineStarts(markdown);
  const endmatter = parseRoughdraftEndmatter(markdown);
  const diagnostics: RfmDiagnostic[] = [];
  const ids = new Map<string, IdReference>();
  const replies: ReplyReference[] = [];
  const summary: RfmValidationSummary = {
    comments: 0,
    suggestions: 0,
    legacyMetadata: 0,
  };

  const addDiagnostic = (
    severity: RfmDiagnosticSeverity,
    code: string,
    message: string,
    offset: number,
  ) => {
    diagnostics.push({
      severity,
      code,
      message,
      offset,
      ...locationForOffset(lineStarts, offset),
    });
  };

  for (const diagnostic of endmatter.diagnostics) {
    addDiagnostic(
      "error",
      diagnostic.code,
      diagnostic.message,
      diagnostic.offset,
    );
  }

  const validateMetadata = (
    metadata: Metadata | null,
    kind: "comment" | "suggestion",
    markerOffset: number,
  ) => {
    if (!metadata) {
      for (const attribute of requiredMetadataAttributes) {
        addDiagnostic(
          "error",
          `missing-metadata-${attribute}`,
          `Missing required metadata attribute \`${attribute}\`.`,
          markerOffset,
        );
      }
      return;
    }

    if (metadata.kind === "reference") {
      const id = metadata.attrs.get("id");
      const entry =
        kind === "comment"
          ? endmatter.comments.get(id ?? "")
          : endmatter.suggestions.get(id ?? "");

      if (!id || !entry) {
        addDiagnostic(
          "error",
          "missing-endmatter-entry",
          `Missing YAML endmatter entry for review id \`${id ?? ""}\`.`,
          metadata.offset,
        );
        return;
      }

      const existing = ids.get(id);
      if (existing) {
        addDiagnostic(
          "error",
          "duplicate-id",
          `Duplicate review id \`${id}\`.`,
          metadata.offset,
        );
      } else {
        ids.set(id, { id, kind, offset: metadata.offset });
      }

      validateEndmatterEntry(id, entry, metadata.offset, addDiagnostic, false);
      return;
    }

    if (metadata.kind === "legacy") {
      summary.legacyMetadata += 1;
      addDiagnostic(
        "warning",
        "legacy-metadata",
        "Legacy metadata is accepted, but canonical attribute metadata is preferred.",
        metadata.offset,
      );
    }

    for (const attribute of requiredMetadataAttributes) {
      if (!metadata.attrs.get(attribute)) {
        addDiagnostic(
          "error",
          `missing-metadata-${attribute}`,
          `Missing required metadata attribute \`${attribute}\`.`,
          metadata.offset,
        );
      }
    }

    const at = metadata.attrs.get("at");
    if (at && !isValidDateTime(at)) {
      addDiagnostic(
        "error",
        "invalid-metadata-at",
        `Metadata attribute \`at\` must be an ISO 8601 date-time.`,
        metadata.offset,
      );
    }

    const id = metadata.attrs.get("id");
    if (id) {
      const existing = ids.get(id);
      if (existing) {
        addDiagnostic(
          "error",
          "duplicate-id",
          `Duplicate review id \`${id}\`.`,
          metadata.offset,
        );
      } else {
        ids.set(id, { id, kind, offset: metadata.offset });
      }
    }

    const parentId = metadata.attrs.get("re");
    if (kind === "comment" && id && parentId) {
      replies.push({ id, parentId, offset: metadata.offset });
    }
  };

  let offset = findYamlFrontmatterBodyStart(markdown);
  const scanEndOffset = endmatter.offset ?? markdown.length;
  let fence: FenceState | null = null;
  const listIndents: number[] = [];
  let previousLineParagraph = false;
  const tableState = createTableState();
  const linkDefState = createLinkDefinitionState();
  let inHtmlComment = false;
  let htmlBlock: HtmlBlockState | null = null;
  let htmlCommentContainerIndent: number | undefined;

  while (offset < scanEndOffset) {
    if (isLineStart(markdown, offset)) {
      const line = lineAt(markdown, offset);
      const nextLine = lineAfter(markdown, markdown.indexOf("\n", offset));
      const wasPreviousLineParagraph = previousLineParagraph;
      const activeIndent =
        listIndents.length > 0 ? listIndents[listIndents.length - 1]! : 0;
      previousLineParagraph = paragraphStateWithTables(
        tableState,
        linkDefState,
        line,
        wasPreviousLineParagraph,
        activeIndent,
        nextLine,
        fence !== null || inHtmlComment || htmlBlock !== null,
      );
      if (fence) {
        if (fenceContainerEnded(line, fence)) {
          fence = null;
        } else if (matchFenceClosing(line, fence)) {
          fence = null;
          previousLineParagraph = false;
          offset = nextLineOffset(markdown, offset);
          continue;
        } else {
          previousLineParagraph = false;
          offset = nextLineOffset(markdown, offset);
          continue;
        }
      }
      let skipLine = false;
      if (inHtmlComment) {
        if (
          htmlCommentContainerIndent !== undefined &&
          line.trim() !== "" &&
          leadingIndentColumns(line) < htmlCommentContainerIndent
        ) {
          // The list container that held the HTML comment ended, so the
          // comment ends with it and the dedented line is scanned normally.
          inHtmlComment = false;
          htmlCommentContainerIndent = undefined;
        } else if (line.includes("-->")) {
          inHtmlComment = false;
          htmlCommentContainerIndent = undefined;
          skipLine = true;
        } else {
          // Interior lines of an HTML comment are not Markdown.
          skipLine = true;
        }
      }
      if (!skipLine && !inHtmlComment) {
        if (htmlBlock) {
          if (htmlBlock.kind === "blank") {
            if (
              htmlBlock.containerIndent !== undefined &&
              line.trim() !== "" &&
              leadingIndentColumns(line) < htmlBlock.containerIndent
            ) {
              // The list container that held the blank-terminated HTML block
              // ended, so the block ends with it and the dedented line is
              // scanned normally.
              htmlBlock = null;
            } else {
              if (line.trim() === "") htmlBlock = null;
              skipLine = true;
            }
          } else if (
            htmlBlock.containerIndent !== undefined &&
            line.trim() !== "" &&
            leadingIndentColumns(line) < htmlBlock.containerIndent
          ) {
            // The list container that held the raw HTML block ended, so the
            // block ends with it and the dedented line is scanned normally.
            htmlBlock = null;
          } else if (htmlBlock.end.test(line)) {
            htmlBlock = null;
            skipLine = true;
          } else {
            skipLine = true;
          }
        }
        if (!skipLine && !htmlBlock) {
          let htmlCommentLine = false;
          if (htmlOpenerText(line).startsWith("<!--")) {
            const commentOrderedInterrupt =
              wasPreviousLineParagraph &&
              isNonInterruptingOrderedMarker(line) &&
              leadingIndentColumns(line) >=
                (listIndents[listIndents.length - 1] ?? 0);
            const commentBase = updateListContext(
              listIndents,
              line,
              wasPreviousLineParagraph,
            );
            const commentPrefix = fencePrefixInfo(
              line,
              listIndents,
              commentBase,
              !commentOrderedInterrupt,
            );
            if (
              commentPrefix &&
              commentPrefix.content.replace(/^[ \t]*/, "").startsWith("<!--")
            ) {
              htmlCommentLine = true;
              if (!line.includes("-->")) {
                inHtmlComment = true;
                htmlCommentContainerIndent = commentPrefix.inContainer
                  ? commentPrefix.containerIndent
                  : undefined;
              }
              skipLine = true;
            }
          }
          if (!htmlCommentLine) {
            const orderedInterrupt =
              wasPreviousLineParagraph &&
              isNonInterruptingOrderedMarker(line) &&
              leadingIndentColumns(line) >=
                (listIndents[listIndents.length - 1] ?? 0);
            const listBase = updateListContext(
              listIndents,
              line,
              wasPreviousLineParagraph,
            );
            const started = htmlBlockStart(
              line,
              listIndents,
              wasPreviousLineParagraph,
              listBase,
              !orderedInterrupt,
            );
            if (started === "done") {
              skipLine = true;
            } else if (started) {
              htmlBlock = started;
              skipLine = true;
            } else {
              const opening = matchFenceOpening(
                line,
                listIndents,
                listBase,
                !orderedInterrupt,
              );
              if (opening) {
                fence = opening;
                skipLine = true;
              }
            }
          }
        }
      }
      if (skipLine || inHtmlComment || htmlBlock) {
        previousLineParagraph = false;
      }
      if (skipLine) {
        offset = nextLineOffset(markdown, offset);
        continue;
      }
    }

    if (fence) {
      offset = nextLineOffset(markdown, offset);
      continue;
    }

    const codeSpanEnd = matchInlineCodeSpan(markdown, offset);
    if (codeSpanEnd !== null) {
      offset = codeSpanEnd;
      continue;
    }

    if (markdown.startsWith("{==", offset)) {
      const end = markdown.indexOf("==}", offset + 3);
      if (end === -1) {
        addDiagnostic(
          "error",
          "unclosed-highlight",
          "Highlight marker is missing closing `==}`.",
          offset,
        );
        offset += 3;
        continue;
      }

      let nextOffset = end + 3;
      let anchoredComments = 0;
      while (markdown.startsWith("{>>", nextOffset)) {
        const parsed = parseComment(markdown, nextOffset, addDiagnostic);
        if (!parsed) break;
        summary.comments += 1;
        anchoredComments += 1;
        validateMetadata(parsed.metadata, "comment", nextOffset);
        nextOffset = parsed.endOffset;
      }

      offset = anchoredComments > 0 ? nextOffset : end + 3;
      continue;
    }

    if (markdown.startsWith("{>>", offset)) {
      const parsed = parseComment(markdown, offset, addDiagnostic);
      if (parsed) {
        summary.comments += 1;
        validateMetadata(parsed.metadata, "comment", offset);
        offset = parsed.endOffset;
        continue;
      }
    }

    const parsedSuggestion = parseSuggestion(markdown, offset, addDiagnostic);
    if (parsedSuggestion) {
      summary.suggestions += 1;
      validateMetadata(parsedSuggestion.metadata, "suggestion", offset);
      offset = parsedSuggestion.endOffset;
      continue;
    }

    offset += 1;
  }

  for (const [id, entry] of endmatter.comments) {
    if (!entry.body && !entry.re) continue;

    const existing = ids.get(id);
    if (existing) {
      addDiagnostic(
        "error",
        "duplicate-id",
        `Duplicate review id \`${id}\`.`,
        endmatter.offset ?? 0,
      );
      continue;
    }

    ids.set(id, { id, kind: "comment", offset: endmatter.offset ?? 0 });
    summary.comments += 1;
    validateEndmatterEntry(
      id,
      entry,
      endmatter.offset ?? 0,
      addDiagnostic,
      Boolean(entry.re),
    );
    if (entry.re) {
      replies.push({
        id,
        parentId: String(entry.re),
        offset: endmatter.offset ?? 0,
      });
    }
  }

  for (const reply of replies) {
    if (reply.id === reply.parentId) {
      addDiagnostic(
        "error",
        "self-reply",
        `Comment \`${reply.id}\` must not reply to itself.`,
        reply.offset,
      );
      continue;
    }

    if (reply.parentId && !ids.has(reply.parentId)) {
      addDiagnostic(
        "warning",
        "missing-reply-target",
        `Comment reply \`re="${reply.parentId}"\` points to a missing id.`,
        reply.offset,
      );
    }
  }

  for (const [id] of endmatter.suggestions) {
    if (endmatter.comments.has(id)) {
      addDiagnostic(
        "error",
        "duplicate-id",
        `Duplicate review id \`${id}\` across comments and suggestions endmatter.`,
        endmatter.offset ?? 0,
      );
    }
  }

  diagnostics.sort((a, b) => a.offset - b.offset);
  const errors = diagnostics.filter(
    (diagnostic) => diagnostic.severity === "error",
  );
  const warnings = diagnostics.filter(
    (diagnostic) => diagnostic.severity === "warning",
  );

  return {
    format: "roughdraft-flavored-markdown",
    version: RFM_VERSION,
    ok: errors.length === 0,
    diagnostics,
    errors,
    warnings,
    summary,
  };
}

export function extractRoughdraftReviewIndex(markdown: string): RfmReviewIndex {
  const lineStarts = createLineStarts(markdown);
  const validation = validateRoughdraftMarkdown(markdown);
  const endmatter = parseRoughdraftEndmatter(markdown);
  const items: RfmReviewItem[] = [];
  const noopDiagnostic = () => {};

  const addComment = (parsed: ParsedComment, anchorText?: string) => {
    const attrs = hydrateMetadataAttrs(parsed.metadata, endmatter, "comment");
    const id = attrs.get("id") ?? `comment-${parsed.offset.toString()}`;
    const parentId = attrs.get("re") ?? null;

    items.push({
      id,
      kind: parentId ? "reply" : "comment",
      parentId,
      author: attrs.get("by") ?? null,
      createdAt: attrs.get("at") ?? null,
      status: attrs.get("status") ?? null,
      text: parsed.content,
      anchorText,
      offset: parsed.offset,
      endOffset: parsed.endOffset,
      ...locationForOffset(lineStarts, parsed.offset),
    });
  };

  const addSuggestion = (parsed: ParsedSuggestion) => {
    const attrs = hydrateMetadataAttrs(
      parsed.metadata,
      endmatter,
      "suggestion",
    );
    const id = attrs.get("id") ?? `suggestion-${parsed.offset.toString()}`;

    items.push({
      id,
      kind: "suggestion",
      suggestionKind: parsed.suggestionKind,
      parentId: null,
      author: attrs.get("by") ?? null,
      createdAt: attrs.get("at") ?? null,
      status: attrs.get("status") ?? null,
      text: parsed.text,
      originalText: parsed.originalText,
      replacementText: parsed.replacementText,
      offset: parsed.offset,
      endOffset: parsed.endOffset,
      ...locationForOffset(lineStarts, parsed.offset),
    });
  };

  let offset = findYamlFrontmatterBodyStart(markdown);
  const scanEndOffset = endmatter.offset ?? markdown.length;
  let fence: FenceState | null = null;
  const listIndents: number[] = [];
  let previousLineParagraph = false;
  const tableState = createTableState();
  const linkDefState = createLinkDefinitionState();
  let inHtmlComment = false;
  let htmlBlock: HtmlBlockState | null = null;
  let htmlCommentContainerIndent: number | undefined;

  while (offset < scanEndOffset) {
    if (isLineStart(markdown, offset)) {
      const line = lineAt(markdown, offset);
      const nextLine = lineAfter(markdown, markdown.indexOf("\n", offset));
      const wasPreviousLineParagraph = previousLineParagraph;
      const activeIndent =
        listIndents.length > 0 ? listIndents[listIndents.length - 1]! : 0;
      previousLineParagraph = paragraphStateWithTables(
        tableState,
        linkDefState,
        line,
        wasPreviousLineParagraph,
        activeIndent,
        nextLine,
        fence !== null || inHtmlComment || htmlBlock !== null,
      );
      if (fence) {
        if (fenceContainerEnded(line, fence)) {
          fence = null;
        } else if (matchFenceClosing(line, fence)) {
          fence = null;
          previousLineParagraph = false;
          offset = nextLineOffset(markdown, offset);
          continue;
        } else {
          previousLineParagraph = false;
          offset = nextLineOffset(markdown, offset);
          continue;
        }
      }
      let skipLine = false;
      if (inHtmlComment) {
        if (
          htmlCommentContainerIndent !== undefined &&
          line.trim() !== "" &&
          leadingIndentColumns(line) < htmlCommentContainerIndent
        ) {
          // The list container that held the HTML comment ended, so the
          // comment ends with it and the dedented line is scanned normally.
          inHtmlComment = false;
          htmlCommentContainerIndent = undefined;
        } else if (line.includes("-->")) {
          inHtmlComment = false;
          htmlCommentContainerIndent = undefined;
          skipLine = true;
        } else {
          // Interior lines of an HTML comment are not Markdown.
          skipLine = true;
        }
      }
      if (!skipLine && !inHtmlComment) {
        if (htmlBlock) {
          if (htmlBlock.kind === "blank") {
            if (
              htmlBlock.containerIndent !== undefined &&
              line.trim() !== "" &&
              leadingIndentColumns(line) < htmlBlock.containerIndent
            ) {
              // The list container that held the blank-terminated HTML block
              // ended, so the block ends with it and the dedented line is
              // scanned normally.
              htmlBlock = null;
            } else {
              if (line.trim() === "") htmlBlock = null;
              skipLine = true;
            }
          } else if (
            htmlBlock.containerIndent !== undefined &&
            line.trim() !== "" &&
            leadingIndentColumns(line) < htmlBlock.containerIndent
          ) {
            // The list container that held the raw HTML block ended, so the
            // block ends with it and the dedented line is scanned normally.
            htmlBlock = null;
          } else if (htmlBlock.end.test(line)) {
            htmlBlock = null;
            skipLine = true;
          } else {
            skipLine = true;
          }
        }
        if (!skipLine && !htmlBlock) {
          let htmlCommentLine = false;
          if (htmlOpenerText(line).startsWith("<!--")) {
            const commentOrderedInterrupt =
              wasPreviousLineParagraph &&
              isNonInterruptingOrderedMarker(line) &&
              leadingIndentColumns(line) >=
                (listIndents[listIndents.length - 1] ?? 0);
            const commentBase = updateListContext(
              listIndents,
              line,
              wasPreviousLineParagraph,
            );
            const commentPrefix = fencePrefixInfo(
              line,
              listIndents,
              commentBase,
              !commentOrderedInterrupt,
            );
            if (
              commentPrefix &&
              commentPrefix.content.replace(/^[ \t]*/, "").startsWith("<!--")
            ) {
              htmlCommentLine = true;
              if (!line.includes("-->")) {
                inHtmlComment = true;
                htmlCommentContainerIndent = commentPrefix.inContainer
                  ? commentPrefix.containerIndent
                  : undefined;
              }
              skipLine = true;
            }
          }
          if (!htmlCommentLine) {
            const orderedInterrupt =
              wasPreviousLineParagraph &&
              isNonInterruptingOrderedMarker(line) &&
              leadingIndentColumns(line) >=
                (listIndents[listIndents.length - 1] ?? 0);
            const listBase = updateListContext(
              listIndents,
              line,
              wasPreviousLineParagraph,
            );
            const started = htmlBlockStart(
              line,
              listIndents,
              wasPreviousLineParagraph,
              listBase,
              !orderedInterrupt,
            );
            if (started === "done") {
              skipLine = true;
            } else if (started) {
              htmlBlock = started;
              skipLine = true;
            } else {
              const opening = matchFenceOpening(
                line,
                listIndents,
                listBase,
                !orderedInterrupt,
              );
              if (opening) {
                fence = opening;
                skipLine = true;
              }
            }
          }
        }
      }
      if (skipLine || inHtmlComment || htmlBlock) {
        previousLineParagraph = false;
      }
      if (skipLine) {
        offset = nextLineOffset(markdown, offset);
        continue;
      }
    }

    if (fence) {
      offset = nextLineOffset(markdown, offset);
      continue;
    }

    const codeSpanEnd = matchInlineCodeSpan(markdown, offset);
    if (codeSpanEnd !== null) {
      offset = codeSpanEnd;
      continue;
    }

    if (markdown.startsWith("{==", offset)) {
      const end = markdown.indexOf("==}", offset + 3);
      if (end === -1) {
        offset += 3;
        continue;
      }

      const anchorText = markdown.slice(offset + 3, end);
      let nextOffset = end + 3;
      let anchoredComments = 0;
      while (markdown.startsWith("{>>", nextOffset)) {
        const parsed = parseComment(markdown, nextOffset, noopDiagnostic);
        if (!parsed) break;
        addComment(parsed, anchorText);
        anchoredComments += 1;
        nextOffset = parsed.endOffset;
      }

      offset = anchoredComments > 0 ? nextOffset : end + 3;
      continue;
    }

    if (markdown.startsWith("{>>", offset)) {
      const parsed = parseComment(markdown, offset, noopDiagnostic);
      if (parsed) {
        addComment(parsed);
        offset = parsed.endOffset;
        continue;
      }
    }

    const parsedSuggestion = parseSuggestion(markdown, offset, noopDiagnostic);
    if (parsedSuggestion) {
      addSuggestion(parsedSuggestion);
      offset = parsedSuggestion.endOffset;
      continue;
    }

    offset += 1;
  }

  for (const [id, entry] of endmatter.comments) {
    if (!entry.body) continue;

    items.push({
      id,
      kind: entry.re ? "reply" : "comment",
      parentId: entry.re ? String(entry.re) : null,
      author: typeof entry.by === "string" ? entry.by : null,
      createdAt: typeof entry.at === "string" ? entry.at : null,
      status: typeof entry.status === "string" ? entry.status : null,
      text: String(entry.body),
      offset: endmatter.offset ?? markdown.length,
      endOffset: endmatter.offset ?? markdown.length,
      ...locationForOffset(lineStarts, endmatter.offset ?? markdown.length),
    });
  }

  return {
    format: "roughdraft-flavored-markdown",
    version: RFM_VERSION,
    items,
    diagnostics: validation.diagnostics,
    summary: {
      comments: items.filter((item) => item.kind === "comment").length,
      replies: items.filter((item) => item.kind === "reply").length,
      suggestions: items.filter((item) => item.kind === "suggestion").length,
      unresolved: items.filter((item) => item.status !== "resolved").length,
    },
  };
}

export function appendRoughdraftDocumentComment(
  markdown: string,
  options: AppendRoughdraftDocumentCommentOptions,
): string {
  assertSafeCommentBodyText(options.message);

  const index = extractRoughdraftReviewIndex(markdown);
  const endmatter = parseRoughdraftEndmatter(markdown);
  const commentId = options.id ?? nextCommentId(index.items);
  const comments = new Map(endmatter.comments);
  comments.set(commentId, {
    body: options.message,
    by: options.author ?? "user",
    at: options.at ?? new Date().toISOString(),
  });

  return writeRoughdraftEndmatter(markdown, {
    comments,
    suggestions: endmatter.suggestions,
  });
}

export function appendRoughdraftReply(
  markdown: string,
  options: AppendRoughdraftReplyOptions,
): string {
  assertSafeCommentBodyText(options.message);

  const index = extractRoughdraftReviewIndex(markdown);
  const parent = index.items.find((item) => item.id === options.parentId);
  if (!parent) {
    throw new Error(`Review item not found: ${options.parentId}`);
  }

  const endmatter = parseRoughdraftEndmatter(markdown);
  if (isEndmatterBackedItem(markdown, parent)) {
    const replyId = options.id ?? nextCommentId(index.items);
    const comments = new Map(endmatter.comments);
    comments.set(replyId, {
      body: options.message,
      by: options.author ?? "AI",
      at: options.at ?? new Date().toISOString(),
      re: options.parentId,
    });
    return writeRoughdraftEndmatter(markdown, {
      comments,
      suggestions: endmatter.suggestions,
    });
  }

  const reply = `{>>${options.message}<<}${serializeMetadataAttributes({
    id: options.id ?? nextCommentId(index.items),
    by: options.author ?? "AI",
    at: options.at ?? new Date().toISOString(),
    re: options.parentId,
  })}`;

  return `${markdown.slice(0, parent.endOffset)}${reply}${markdown.slice(parent.endOffset)}`;
}

function assertSafeCommentBodyText(message: string): void {
  const match = message.match(CRITICMARKUP_CLOSE_DELIMITER_PATTERN);
  if (!match) return;

  throw new Error(
    `Reply text contains CriticMarkup close delimiter "${match[0]}". Rewrite the reply without raw CriticMarkup delimiters.`,
  );
}

export function markRoughdraftResolved(
  markdown: string,
  options: MarkRoughdraftResolvedOptions,
): string {
  const index = extractRoughdraftReviewIndex(markdown);
  const target = index.items.find((item) => item.id === options.targetId);
  if (!target) {
    throw new Error(`Review item not found: ${options.targetId}`);
  }

  const endmatter = parseRoughdraftEndmatter(markdown);
  const endmatterKind = endmatter.comments.has(options.targetId)
    ? "comment"
    : endmatter.suggestions.has(options.targetId)
      ? "suggestion"
      : null;

  if (endmatterKind) {
    const comments = new Map(endmatter.comments);
    const suggestions = new Map(endmatter.suggestions);
    const map = endmatterKind === "comment" ? comments : suggestions;
    const current = map.get(options.targetId) ?? {};
    map.set(options.targetId, {
      ...current,
      status: "resolved",
      ...(options.summary ? { resolved: options.summary } : {}),
    });
    return writeRoughdraftEndmatter(markdown, { comments, suggestions });
  }

  const metadataStart = findCanonicalMetadataStart(markdown, target.endOffset);
  if (metadataStart === null) {
    throw new Error(
      `Review item has no canonical metadata: ${options.targetId}`,
    );
  }

  const metadata = parseCanonicalMetadata(markdown, metadataStart);
  if (!metadata) {
    throw new Error(`Review item has invalid metadata: ${options.targetId}`);
  }

  metadata.attrs.set("status", "resolved");
  if (options.summary) {
    metadata.attrs.set("resolved", options.summary);
  }

  return `${markdown.slice(0, metadata.offset)}${serializeMetadataAttributes(
    Object.fromEntries(metadata.attrs),
  )}${markdown.slice(metadata.endOffset)}`;
}

function createLineStarts(markdown: string): number[] {
  const lineStarts = [0];

  for (let index = 0; index < markdown.length; index += 1) {
    if (markdown[index] === "\n") {
      lineStarts.push(index + 1);
    }
  }

  return lineStarts;
}

function locationForOffset(
  lineStarts: readonly number[],
  offset: number,
): { line: number; column: number } {
  let low = 0;
  let high = lineStarts.length - 1;

  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const lineStart = lineStarts[middle] ?? 0;
    const nextLineStart = lineStarts[middle + 1] ?? Number.POSITIVE_INFINITY;

    if (offset < lineStart) {
      high = middle - 1;
    } else if (offset >= nextLineStart) {
      low = middle + 1;
    } else {
      return {
        line: middle + 1,
        column: offset - lineStart + 1,
      };
    }
  }

  const lastLineStart = lineStarts[lineStarts.length - 1] ?? 0;
  return {
    line: lineStarts.length,
    column: offset - lastLineStart + 1,
  };
}

function isLineStart(markdown: string, offset: number): boolean {
  return offset === 0 || markdown[offset - 1] === "\n";
}

function nextLineOffset(markdown: string, offset: number): number {
  const nextNewline = markdown.indexOf("\n", offset);
  return nextNewline === -1 ? markdown.length : nextNewline + 1;
}

function lineAt(markdown: string, offset: number): string {
  const lineEnd = nextLineOffset(markdown, offset);
  return markdown.slice(offset, lineEnd).replace(/\r?\n$/, "");
}

function matchInlineCodeSpan(markdown: string, offset: number): number | null {
  if (markdown[offset] !== "`") return null;
  let backslashes = 0;
  while (
    offset - backslashes - 1 >= 0 &&
    markdown[offset - backslashes - 1] === "\\"
  ) {
    backslashes += 1;
  }
  if (backslashes % 2 === 1) return null;

  let length = 1;
  while (markdown[offset + length] === "`") {
    length += 1;
  }

  let blockEnd = markdown.length;
  for (
    let newline = markdown.indexOf("\n", offset + length);
    newline !== -1;
    newline = markdown.indexOf("\n", newline + 1)
  ) {
    const nextStart = newline + 1;
    const nextEnd = markdown.indexOf("\n", nextStart);
    let nextLine = markdown.slice(
      nextStart,
      nextEnd === -1 ? markdown.length : nextEnd,
    );
    if (nextLine.endsWith("\r")) nextLine = nextLine.slice(0, -1);
    if (!continuesInlineCodeBlock(nextLine, 0)) {
      blockEnd = newline;
      break;
    }
  }
  const closing = markdown.indexOf("`".repeat(length), offset + length);
  return closing === -1 || closing >= blockEnd ? null : closing + length;
}

function parseComment(
  markdown: string,
  offset: number,
  addDiagnostic: (
    severity: RfmDiagnosticSeverity,
    code: string,
    message: string,
    offset: number,
  ) => void,
): ParsedComment | null {
  const close = markdown.indexOf("<<}", offset + 3);
  if (close === -1) {
    addDiagnostic(
      "error",
      "unclosed-comment",
      "Comment marker is missing closing `<<}`.",
      offset,
    );
    return null;
  }

  const metadata = parseMetadata(markdown, close + 3, true, addDiagnostic);

  return {
    content: markdown.slice(offset + 3, close),
    metadata,
    offset,
    markerEndOffset: close + 3,
    endOffset: metadata?.endOffset ?? close + 3,
  };
}

function parseSuggestion(
  markdown: string,
  offset: number,
  addDiagnostic: (
    severity: RfmDiagnosticSeverity,
    code: string,
    message: string,
    offset: number,
  ) => void,
): ParsedSuggestion | null {
  const addition = parseWrappedMarker(markdown, offset, "{++", "++}");
  if (addition) {
    const metadata = parseMetadata(
      markdown,
      addition.endOffset,
      false,
      addDiagnostic,
    );
    return {
      suggestionKind: "addition",
      text: markdown.slice(offset + 3, addition.endOffset - 3),
      metadata,
      offset,
      markerEndOffset: addition.endOffset,
      endOffset: metadata?.endOffset ?? addition.endOffset,
    };
  }
  if (markdown.startsWith("{++", offset)) {
    addDiagnostic(
      "error",
      "unclosed-addition",
      "Addition marker is missing closing `++}`.",
      offset,
    );
    return null;
  }

  const deletion = parseWrappedMarker(markdown, offset, "{--", "--}");
  if (deletion) {
    const metadata = parseMetadata(
      markdown,
      deletion.endOffset,
      false,
      addDiagnostic,
    );
    const text = markdown.slice(offset + 3, deletion.endOffset - 3);
    return {
      suggestionKind: "deletion",
      text,
      originalText: text,
      metadata,
      offset,
      markerEndOffset: deletion.endOffset,
      endOffset: metadata?.endOffset ?? deletion.endOffset,
    };
  }
  if (markdown.startsWith("{--", offset)) {
    addDiagnostic(
      "error",
      "unclosed-deletion",
      "Deletion marker is missing closing `--}`.",
      offset,
    );
    return null;
  }

  if (markdown.startsWith("{~~", offset)) {
    const separator = markdown.indexOf("~>", offset + 3);
    const close =
      separator === -1 ? -1 : markdown.indexOf("~~}", separator + 2);

    if (separator === -1 || close === -1) {
      addDiagnostic(
        "error",
        "unclosed-substitution",
        "Substitution marker is missing `~>` or closing `~~}`.",
        offset,
      );
      return null;
    }

    const endOffset = close + 3;
    const metadata = parseMetadata(markdown, endOffset, false, addDiagnostic);
    return {
      suggestionKind: "substitution",
      text: markdown.slice(separator + 2, close),
      originalText: markdown.slice(offset + 3, separator),
      replacementText: markdown.slice(separator + 2, close),
      metadata,
      offset,
      markerEndOffset: endOffset,
      endOffset: metadata?.endOffset ?? endOffset,
    };
  }

  return null;
}

function parseWrappedMarker(
  markdown: string,
  offset: number,
  open: string,
  close: string,
): { endOffset: number } | null {
  if (!markdown.startsWith(open, offset)) return null;

  const closeOffset = markdown.indexOf(close, offset + open.length);
  return closeOffset === -1 ? null : { endOffset: closeOffset + close.length };
}

function parseMetadata(
  markdown: string,
  offset: number,
  allowLegacy: boolean,
  addDiagnostic: (
    severity: RfmDiagnosticSeverity,
    code: string,
    message: string,
    offset: number,
  ) => void,
): Metadata | null {
  if (allowLegacy && markdown.startsWith("{@", offset)) {
    const close = markdown.indexOf("@}", offset + 2);
    if (close === -1) {
      addDiagnostic(
        "error",
        "invalid-metadata-syntax",
        "Legacy metadata is missing closing `@}`.",
        offset,
      );
      return null;
    }

    return {
      attrs: parseLegacyAttributes(markdown.slice(offset + 2, close)),
      kind: "legacy",
      offset,
      endOffset: close + 2,
    };
  }

  if (markdown[offset] !== "{") return null;

  const reference = parseIdReference(markdown, offset);
  if (reference) {
    return reference;
  }

  const parsed = parseCanonicalMetadata(markdown, offset);
  if (parsed) return parsed;

  if (looksLikeMetadata(markdown, offset)) {
    addDiagnostic(
      "error",
      "invalid-metadata-syntax",
      "Metadata must use a compact reference such as `{#c1}` backed by final YAML endmatter, or a valid compatibility attribute block.",
      offset,
    );
  }

  return null;
}

function parseIdReference(markdown: string, offset: number): Metadata | null {
  const match = markdown.slice(offset).match(/^\{#([A-Za-z][A-Za-z0-9_-]*)\}/);
  if (!match) return null;

  return {
    attrs: new Map([["id", match[1] ?? ""]]),
    kind: "reference",
    offset,
    endOffset: offset + match[0].length,
  };
}

function parseCanonicalMetadata(
  markdown: string,
  offset: number,
): Metadata | null {
  let cursor = offset + 1;
  const attrs = new Map<string, string>();
  let sawAttribute = false;

  while (cursor < markdown.length) {
    cursor = skipSpaces(markdown, cursor);

    if (markdown[cursor] === "}") {
      if (!sawAttribute) return null;
      return {
        attrs,
        kind: "canonical",
        offset,
        endOffset: cursor + 1,
      };
    }

    const nameStart = cursor;
    while (
      cursor < markdown.length &&
      /[A-Za-z0-9_-]/.test(markdown[cursor] ?? "")
    ) {
      cursor += 1;
    }
    const name = markdown.slice(nameStart, cursor);
    if (!attributeNamePattern.test(name) || markdown[cursor] !== "=") {
      return null;
    }
    cursor += 1;

    if (markdown[cursor] !== '"') return null;
    cursor += 1;

    let value = "";
    while (cursor < markdown.length) {
      const character = markdown[cursor];
      if (character === "\\") {
        const next = markdown[cursor + 1];
        if (next === undefined) return null;
        value += next;
        cursor += 2;
        continue;
      }

      if (character === '"') {
        cursor += 1;
        attrs.set(name, value);
        sawAttribute = true;
        break;
      }

      if (character === "\n" || character === "\r") return null;
      value += character;
      cursor += 1;
    }

    if (!attrs.has(name)) return null;
  }

  return null;
}

function parseLegacyAttributes(metadata: string): Map<string, string> {
  const attrs = new Map<string, string>();

  for (const part of metadata.split(";")) {
    const [rawKey, ...valueParts] = part.split(":");
    const key = rawKey?.trim();
    const value = valueParts.join(":").trim();
    if (!key || !value) continue;
    attrs.set(key, value);
  }

  return attrs;
}

function parseRoughdraftEndmatter(markdown: string): RoughdraftEndmatter {
  const empty: RoughdraftEndmatter = {
    comments: new Map(),
    suggestions: new Map(),
    data: null,
    raw: null,
    offset: null,
    diagnostics: [],
  };
  const match = findFinalYamlEndmatter(markdown);
  if (!match) return empty;

  let parsed: unknown;
  try {
    parsed = parseYaml(match.yaml);
  } catch (error) {
    if (!match.raw.includes("{#") || !looksLikeReviewEndmatterYaml(match.yaml))
      return empty;

    return {
      ...empty,
      raw: match.raw,
      offset: match.offset,
      diagnostics: [
        {
          code: "invalid-endmatter-yaml",
          message: `YAML endmatter could not be parsed: ${error instanceof Error ? error.message : String(error)}`,
          offset: match.offset,
        },
      ],
    };
  }

  if (!isPlainObject(parsed)) return empty;
  const hasRoughdraftKeys =
    isPlainObject(parsed.comments) || isPlainObject(parsed.suggestions);
  if (!hasRoughdraftKeys) return empty;
  if (
    !markdown.slice(0, match.offset).includes("{#") &&
    !hasDocumentLevelComment(parsed)
  ) {
    return empty;
  }

  return {
    comments: readEndmatterEntries(parsed.comments),
    suggestions: readEndmatterEntries(parsed.suggestions),
    data: parsed,
    raw: match.raw,
    offset: match.offset,
    diagnostics: [],
  };
}

function hasDocumentLevelComment(parsed: Record<string, unknown>): boolean {
  const comments = readEndmatterEntries(parsed.comments);
  for (const entry of comments.values()) {
    if (
      typeof entry.body === "string" &&
      typeof entry.by === "string" &&
      typeof entry.at === "string" &&
      !entry.re
    ) {
      return true;
    }
  }

  return false;
}

function looksLikeReviewEndmatterYaml(yaml: string): boolean {
  return /^(?:comments|suggestions):[ \t]*(?:\r?\n|$)/m.test(yaml);
}

function isReviewEndmatterOpener(markdown: string, lineStart: number): boolean {
  // The writer appends `---` followed by a `comments:`/`suggestions:` mapping.
  // Body text such as `comments: intro.` has a scalar value, so a real
  // frontmatter closer must not be skipped.
  return /^---[ \t]*(?:\r?\n)(?:comments|suggestions):[ \t]*(?:\r?\n)[ \t]+\S/.test(
    markdown.slice(lineStart),
  );
}

function isValidYamlFrontmatterContent(content: string): boolean {
  try {
    const parsed: unknown = parseYaml(content);
    return (
      parsed === null || (typeof parsed === "object" && !Array.isArray(parsed))
    );
  } catch {
    return false;
  }
}

/**
 * Find `---` line delimiters outside fenced code blocks. A fence that is never
 * closed runs to EOF, so a YAML example in it is not mistaken for endmatter.
 */
function indentationColumns(value: string, startColumn = 0): number {
  let column = startColumn;
  for (const ch of value) {
    if (ch === "\t") column += 4 - (column % 4);
    else column += 1;
  }
  return column;
}

function leadingIndentColumns(line: string): number {
  return indentationColumns(/^[ \t]*/.exec(line)?.[0] ?? "");
}

const HTML_BLOCK_TAGS =
  "address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h1|h2|h3|h4|h5|h6|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul";
const STANDALONE_HTML_TAG =
  /^(?:<[A-Za-z][A-Za-z0-9-]*(?:\s+[A-Za-z_:][A-Za-z0-9_.:-]*(?:\s*=\s*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?)*\s*\/?>|<\/[A-Za-z][A-Za-z0-9-]*\s*>)$/;

type HtmlBlockState =
  | { kind: "blank"; containerIndent?: number }
  | { kind: "until"; end: RegExp; close: string; containerIndent?: number };

function isThematicBreak(line: string, baseIndent = 0): boolean {
  if (leadingIndentColumns(line) - baseIndent > 3) return false;
  const trimmed = line.replace(/^[ \t]*/, "");
  return /^([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(trimmed);
}

function isLazyParagraphContinuation(
  line: string,
  activeIndent: number,
): boolean {
  if (line.trim() === "") return false;
  if (leadingIndentColumns(line) >= activeIndent) return false;
  if (isThematicBreak(line, activeIndent)) return false;
  const trimmed = line.replace(/^[ \t]*/, "");
  if (/^(?:[-+*]|\d{1,9}[.)])(?:[ \t]+|$)/.test(trimmed)) return false;
  if (/^(?:`{3,}|~{3,})/.test(trimmed)) return false;
  if (/^<!--/.test(trimmed)) return false;
  if (/^#{1,6}(?:[ \t]|$)/.test(trimmed)) return false;
  if (/^>/.test(trimmed)) return false;
  if (/^---[ \t]*$/.test(trimmed)) return false;
  if (
    new RegExp(
      `^</?(?:${HTML_BLOCK_TAGS}|pre|script|style|textarea|details)(?=[\\s>/]|$)`,
      "i",
    ).test(trimmed)
  ) {
    return false;
  }
  return true;
}

function htmlOpenerText(line: string): string {
  let rest = line;
  for (;;) {
    const marker = rest.match(/^[ \t]*(?:[-+*]|\d{1,9}[.)])(?:[ \t]+|$)/);
    if (!marker) break;
    rest = rest.slice(marker[0].length);
    if (rest === "") return "";
  }
  return rest.replace(/^[ \t]*/, "");
}

function isLinkReferenceDefinitionLine(
  line: string,
  nextLine?: string,
  baseIndent = 0,
): boolean {
  const trimmed = htmlOpenerText(line);
  if (
    /^\[(?:[^\]\\]|\\.){1,999}\]:[ \t]*(?:<[^<>\n]*>|\S+)(?:[ \t]+(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^()\\]|\\.)*\)))?[ \t]*$/.test(
      trimmed,
    )
  ) {
    return true;
  }
  if (!/^\[(?:[^\]\\]|\\.){1,999}\]:[ \t]*$/.test(trimmed)) return false;
  // A bare label is only a definition when the next line supplies the destination.
  if (nextLine === undefined || leadingIndentColumns(nextLine) - baseIndent > 3)
    return false;
  const nextTrimmed = nextLine.replace(/^[ \t]*/, "");
  if (/^(?:[-+*]|\d{1,9}[.)])(?:[ \t]+|$)/.test(nextTrimmed)) return false;
  if (/^(?:`{3,}|~{3,}|#{1,6}(?:[ \t]|$)|>|<!--)/.test(nextTrimmed))
    return false;
  return /^(?:<[^<>\n]*>|\S+)(?:[ \t]+(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^()\\]|\\.)*\)))?[ \t]*$/.test(
    nextTrimmed,
  );
}

function lineAfter(text: string, newline: number): string | undefined {
  if (newline === -1) return undefined;
  const start = newline + 1;
  const end = text.indexOf("\n", start);
  const raw = text.slice(start, end === -1 ? text.length : end);
  return raw.endsWith("\r") ? raw.slice(0, -1) : raw;
}

function splitTableRowCells(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let backslashes = 0;
  for (const ch of line) {
    if (ch === "|") {
      if (backslashes % 2 === 1) {
        current += ch;
      } else {
        cells.push(current);
        current = "";
      }
      backslashes = 0;
      continue;
    }
    if (ch === "\\") backslashes += 1;
    else backslashes = 0;
    current += ch;
  }
  cells.push(current);
  return cells;
}

function tableRowColumnCount(line: string): number | null {
  const trimmed = htmlOpenerText(line).trim();
  if (!trimmed || !trimmed.includes("|")) return null;
  const cells = splitTableRowCells(trimmed).map((cell) => cell.trim());
  if (cells.length > 0 && cells[0] === "") cells.shift();
  if (cells.length > 0 && cells[cells.length - 1] === "") cells.pop();
  return cells.length > 0 ? cells.length : null;
}

function isTableDelimiterRow(line: string): number | null {
  const trimmed = htmlOpenerText(line).trim();
  if (!trimmed.includes("|")) return null;
  const cells = splitTableRowCells(trimmed).map((cell) => cell.trim());
  if (cells.length > 0 && cells[0] === "") cells.shift();
  if (cells.length > 0 && cells[cells.length - 1] === "") cells.pop();
  if (cells.length === 0) return null;
  if (!cells.every((cell) => /^:?-{1,}:?$/.test(cell))) return null;
  return cells.length;
}

function isLinkReferenceDestinationLine(line: string, baseIndent = 0): boolean {
  if (line.trim() === "" || leadingIndentColumns(line) - baseIndent > 3)
    return false;
  const trimmed = line.replace(/^[ \t]*/, "");
  if (/^(?:[-+*]|\d{1,9}[.)])(?:[ \t]+|$)/.test(trimmed)) return false;
  if (/^(?:`{3,}|~{3,}|#{1,6}(?:[ \t]|$)|>|<!--)/.test(trimmed)) return false;
  return /^(?:<[^<>\n]*>|\S+)(?:[ \t]+(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^()\\]|\\.)*\)))?[ \t]*$/.test(
    trimmed,
  );
}

function isLinkReferenceTitleLine(line: string, baseIndent = 0): boolean {
  if (leadingIndentColumns(line) - baseIndent > 3) return false;
  const trimmed = line.replace(/^[ \t]*/, "");
  return /^(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^()\\]|\\.)*\))[ \t]*$/.test(
    trimmed,
  );
}

function hasInlineLinkTitle(trimmed: string): boolean {
  return /[ \t]+(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^()\\]|\\.)*\))[ \t]*$/.test(
    trimmed,
  );
}

type LinkTitleDelimiter = '"' | "'" | "(";

function linkTitleClosingDelimiter(open: LinkTitleDelimiter): string {
  return open === "(" ? ")" : open;
}

function hasLinkTitleClosingDelimiter(
  rest: string,
  open: LinkTitleDelimiter,
): boolean {
  const close = linkTitleClosingDelimiter(open);
  let backslashes = 0;
  for (const ch of rest) {
    if (ch === close && backslashes % 2 === 0) return true;
    if (ch === "\\") backslashes += 1;
    else backslashes = 0;
  }
  return false;
}

function multilineLinkTitleStart(
  line: string,
  baseIndent = 0,
): LinkTitleDelimiter | null {
  if (line.trim() === "" || leadingIndentColumns(line) - baseIndent > 3)
    return null;
  const trimmed = line.replace(/^[ \t]*/, "");
  const open = trimmed[0];
  if (open !== '"' && open !== "'" && open !== "(") return null;
  return hasLinkTitleClosingDelimiter(trimmed.slice(1), open) ? null : open;
}

function multilineLinkTitleAfterDestination(
  trimmed: string,
): LinkTitleDelimiter | null {
  const destinationPart = trimmed.replace(
    /^\[(?:[^\]\\]|\\.){1,999}\]:[ \t]*/,
    "",
  );
  const match = destinationPart.match(/^(?:<[^<>\n]*>|\S+)[ \t]+(["'(])/);
  if (!match) return null;
  const open = match[1] as LinkTitleDelimiter;
  const rest = destinationPart.slice(match[0].length);
  return hasLinkTitleClosingDelimiter(rest, open) ? null : open;
}

interface LinkDefinitionUpdate {
  continuation: LinkDefinitionContinuation;
  titleDelimiter: LinkTitleDelimiter | null;
}

function linkDefinitionUpdate(
  line: string,
  nextLine: string | undefined,
  baseIndent = 0,
): LinkDefinitionUpdate {
  const trimmed = htmlOpenerText(line);
  if (/^\[(?:[^\]\\]|\\.){1,999}\]:[ \t]*$/.test(trimmed)) {
    // A bare label is a definition only when the next line supplies the destination.
    if (
      nextLine !== undefined &&
      isLinkReferenceDestinationLine(nextLine, baseIndent)
    ) {
      const nextTrimmed = htmlOpenerText(nextLine);
      const multiline = multilineLinkTitleAfterDestination(nextTrimmed);
      if (multiline)
        return { continuation: "title-open", titleDelimiter: multiline };
      return { continuation: "destination", titleDelimiter: null };
    }
    return { continuation: null, titleDelimiter: null };
  }
  if (
    /^\[(?:[^\]\\]|\\.){1,999}\]:[ \t]*(?:<[^<>\n]*>|\S+)(?:[ \t]+(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^()\\]|\\.)*\)))?[ \t]*$/.test(
      trimmed,
    )
  ) {
    if (hasInlineLinkTitle(trimmed))
      return { continuation: null, titleDelimiter: null };
    const multiline = multilineLinkTitleAfterDestination(trimmed);
    if (multiline)
      return { continuation: "title-open", titleDelimiter: multiline };
    return { continuation: "title", titleDelimiter: null };
  }
  return { continuation: null, titleDelimiter: null };
}

type LinkDefinitionContinuation = "destination" | "title" | "title-open" | null;

interface LinkDefinitionState {
  continuation: LinkDefinitionContinuation;
  titleDelimiter: LinkTitleDelimiter | null;
}

function createLinkDefinitionState(): LinkDefinitionState {
  return { continuation: null, titleDelimiter: null };
}

interface TableState {
  inTable: number | null;
  pendingHeader: number | null;
}

function createTableState(): TableState {
  return { inTable: null, pendingHeader: null };
}

function paragraphStateWithTables(
  table: TableState,
  linkDef: LinkDefinitionState,
  line: string,
  wasPreviousLineParagraph: boolean,
  activeIndent: number,
  nextLine: string | undefined,
  inBlock: boolean,
): boolean {
  if (inBlock) {
    table.inTable = null;
    table.pendingHeader = null;
    linkDef.continuation = null;
    linkDef.titleDelimiter = null;
    return paragraphStateForLine(
      line,
      wasPreviousLineParagraph,
      activeIndent,
      nextLine,
    );
  }
  const wasParagraphBefore = wasPreviousLineParagraph;
  if (linkDef.continuation !== null) {
    if (linkDef.continuation === "destination") {
      if (isLinkReferenceDestinationLine(line, activeIndent)) {
        const trimmed = line.replace(/^[ \t]*/, "");
        const multiline = multilineLinkTitleAfterDestination(trimmed);
        if (multiline) {
          linkDef.continuation = "title-open";
          linkDef.titleDelimiter = multiline;
        } else {
          linkDef.continuation = hasInlineLinkTitle(trimmed) ? null : "title";
          linkDef.titleDelimiter = null;
        }
        table.inTable = null;
        table.pendingHeader = null;
        return false;
      }
    } else if (linkDef.continuation === "title-open") {
      if (line.trim() !== "") {
        if (
          leadingIndentColumns(line) - activeIndent <= 3 &&
          linkDef.titleDelimiter !== null &&
          hasLinkTitleClosingDelimiter(
            line.replace(/^[ \t]*/, ""),
            linkDef.titleDelimiter,
          )
        ) {
          linkDef.continuation = null;
          linkDef.titleDelimiter = null;
        }
        table.inTable = null;
        table.pendingHeader = null;
        return false;
      }
    } else if (isLinkReferenceTitleLine(line, activeIndent)) {
      linkDef.continuation = null;
      linkDef.titleDelimiter = null;
      table.inTable = null;
      table.pendingHeader = null;
      return false;
    } else {
      const multiline = multilineLinkTitleStart(line, activeIndent);
      if (multiline) {
        linkDef.continuation = "title-open";
        linkDef.titleDelimiter = multiline;
        table.inTable = null;
        table.pendingHeader = null;
        return false;
      }
    }
    linkDef.continuation = null;
    linkDef.titleDelimiter = null;
  }
  if (table.inTable !== null) {
    if (
      line.trim() !== "" &&
      tableRowColumnCount(line) !== null &&
      isTableDelimiterRow(line) === null
    ) {
      table.pendingHeader = null;
      return false;
    }
    table.inTable = null;
    wasPreviousLineParagraph = false;
  }
  if (table.pendingHeader !== null) {
    const delimiterColumns = isTableDelimiterRow(line);
    if (delimiterColumns !== null && delimiterColumns === table.pendingHeader) {
      table.inTable = delimiterColumns;
      table.pendingHeader = null;
      return false;
    }
    table.pendingHeader = null;
  }
  const paragraph = paragraphStateForLine(
    line,
    wasPreviousLineParagraph,
    activeIndent,
    nextLine,
  );
  if (!wasParagraphBefore) {
    const linkUpdate = linkDefinitionUpdate(line, nextLine, activeIndent);
    linkDef.continuation = linkUpdate.continuation;
    linkDef.titleDelimiter = linkUpdate.titleDelimiter;
  } else {
    linkDef.continuation = null;
    linkDef.titleDelimiter = null;
  }
  const columns = tableRowColumnCount(line);
  if (paragraph && columns !== null && isTableDelimiterRow(line) === null) {
    table.pendingHeader = columns;
  }
  return paragraph;
}

function isParagraphBlockLine(
  line: string,
  nextLine?: string,
  baseIndent = 0,
): boolean {
  if (line.trim() === "") return false;
  if (isThematicBreak(line)) return false;
  const trimmed = htmlOpenerText(line);
  if (trimmed === "") return false;
  if (isLinkReferenceDefinitionLine(line, nextLine, baseIndent)) return false;
  if (/^#{1,6}(?:[ \t]|$)/.test(trimmed)) return false;
  if (/^(?:`{3,}|~{3,})/.test(trimmed)) return false;
  if (/^<!--/.test(trimmed)) return false;
  if (/^>/.test(trimmed)) return false;
  if (/^---[ \t]*$/.test(trimmed)) return false;
  if (
    new RegExp(
      `^</?(?:${HTML_BLOCK_TAGS}|pre|script|style|textarea|details)(?=[\\s>/]|$)`,
      "i",
    ).test(trimmed)
  ) {
    return false;
  }
  return true;
}

function paragraphStateForLine(
  line: string,
  wasPreviousLineParagraph: boolean,
  activeIndent: number,
  nextLine?: string,
): boolean {
  if (wasPreviousLineParagraph && isSetextUnderline(line, activeIndent)) {
    return false;
  }
  const indent = leadingIndentColumns(line);
  if (wasPreviousLineParagraph && indent - activeIndent >= 4) {
    // Indented code cannot interrupt a paragraph, so this stays paragraph text.
    return true;
  }
  if (
    wasPreviousLineParagraph &&
    isNonInterruptingOrderedMarker(line) &&
    indent >= activeIndent
  ) {
    // An ordered list starting above 1 cannot interrupt a paragraph.
    return true;
  }
  if (
    !wasPreviousLineParagraph &&
    line.trim() !== "" &&
    indent - activeIndent >= 4
  ) {
    // A fresh four-column indented line starts an indented code block.
    return false;
  }
  if (
    wasPreviousLineParagraph &&
    isLinkReferenceDefinitionLine(line, nextLine, activeIndent)
  ) {
    // A link reference definition cannot interrupt a paragraph.
    return true;
  }
  return isParagraphBlockLine(line, nextLine, activeIndent);
}

function isNonInterruptingOrderedMarker(line: string): boolean {
  const marker = line.match(/^[ \t]*(\d{1,9})[.)](?:[ \t]+|$)/);
  return Boolean(marker && marker[1] !== "1");
}

function isSetextUnderline(line: string, baseIndent = 0): boolean {
  if (leadingIndentColumns(line) - baseIndent > 3) return false;
  const trimmed = line.replace(/^[ \t]*/, "");
  return /^(?:=+|-+)[ \t]*$/.test(trimmed);
}

function updateListContext(
  listIndents: number[],
  line: string,
  allowLazyContinuation = false,
): number {
  const activeIndent =
    listIndents.length > 0 ? listIndents[listIndents.length - 1]! : 0;
  if (line.trim() === "") return activeIndent;
  const indent = leadingIndentColumns(line);
  if (
    allowLazyContinuation &&
    activeIndent > 0 &&
    isLazyParagraphContinuation(line, activeIndent)
  ) {
    return activeIndent;
  }
  // A setext underline (`Heading` then `-`) is paragraph text, not an empty
  // list item; it must not open a container for following fences.
  if (allowLazyContinuation && isSetextUnderline(line, activeIndent)) {
    return activeIndent;
  }
  // An ordered list that does not start at 1 cannot interrupt a paragraph in
  // the same container, so its marker is paragraph text and must not open a
  // list container. A dedented marker closes its container instead, and a
  // marker that continues an existing list is a valid sibling item.
  if (
    allowLazyContinuation &&
    isNonInterruptingOrderedMarker(line) &&
    indent >= activeIndent
  ) {
    return activeIndent;
  }
  while (
    listIndents.length > 0 &&
    indent < listIndents[listIndents.length - 1]!
  ) {
    listIndents.pop();
  }
  // A thematic break (`- - -`, `* * *`) is not a list marker; it must not
  // open a list container for fences that follow.
  if (isThematicBreak(line, activeIndent)) {
    return listIndents.length > 0 ? listIndents[listIndents.length - 1]! : 0;
  }
  const marker = line.match(
    /^([ \t]*)((?:(?:[-+*]|\d{1,9}[.)])(?:[ \t]+|$))+)/,
  );
  if (!marker) {
    return listIndents.length > 0 ? listIndents[listIndents.length - 1]! : 0;
  }
  const lead = marker[1] ?? "";
  const markersText = marker[2] ?? "";
  const leadIndent = indentationColumns(lead);
  const base =
    listIndents.length > 0 ? listIndents[listIndents.length - 1]! : 0;
  if (leadIndent - base > 3) return base;
  // A stacked prefix (`- - item`) opens one container per marker; record each
  // one so continuation fences inherit the innermost content column.
  let prefix = lead;
  let activeBase = base;
  const chunks = markersText.match(/(?:[-+*]|\d{1,9}[.)])(?:[ \t]+|$)/g);
  for (const chunk of chunks ?? []) {
    const markerText = /^(?:[-+*]|\d{1,9}[.)])/.exec(chunk)?.[0] ?? chunk;
    const padding = chunk.slice(markerText.length);
    const markerStart = indentationColumns(prefix);
    const markerEnd = markerStart + markerText.length;
    // Expand tabs in the padding from the column where the marker ends, so
    // `-\tItem` ends its padding at column 4 rather than column 5.
    const paddingColumns = indentationColumns(padding, markerEnd) - markerEnd;
    // CommonMark: five or more spaces after a marker (or an empty marker
    // line) put the content at marker width + 1; the extra spaces belong to
    // the content, not to the list container indent.
    const containerIndent =
      paddingColumns === 0 || paddingColumns > 4
        ? markerEnd + 1
        : markerEnd + paddingColumns;
    prefix += chunk;
    if (activeBase !== containerIndent) {
      listIndents.push(containerIndent);
      activeBase = containerIndent;
    }
  }
  // A marker line opens its own container. Its prefix belongs to the enclosing
  // list indent that was active before this push.
  return base;
}

function htmlBlockStart(
  line: string,
  listIndents: number[] = [],
  previousLineParagraph = false,
  markerBase?: number,
  allowMarkers = true,
): HtmlBlockState | "done" | null {
  const prefix = fencePrefixInfo(line, listIndents, markerBase, allowMarkers);
  if (!prefix) return null;
  const containerIndent = prefix.inContainer
    ? prefix.containerIndent
    : undefined;
  const trimmed = prefix.content.replace(/^[ \t]*/, "");
  const until = (end: RegExp, close: string): HtmlBlockState => ({
    kind: "until",
    end,
    close,
    ...(containerIndent !== undefined ? { containerIndent } : {}),
  });
  const blank = (): HtmlBlockState => ({
    kind: "blank",
    ...(containerIndent !== undefined ? { containerIndent } : {}),
  });
  const raw = trimmed.match(/^<(pre|script|style|textarea)(?=[\s>]|$)/i);
  if (raw?.[1]) {
    const end = new RegExp(`</${raw[1]}>`, "i");
    return end.test(trimmed.slice(raw[0].length))
      ? "done"
      : until(end, `</${raw[1].toLowerCase()}>`);
  }
  // CommonMark HTML block types 3-5: processing instruction, declaration and
  // CDATA, each terminated by its own closing token.
  if (/^<\?/.test(trimmed)) {
    return /\?>/.test(trimmed.slice(2)) ? "done" : until(/\?>/, "?>");
  }
  if (/^<!\[CDATA\[/.test(trimmed)) {
    return /\]\]>/.test(trimmed.slice(9)) ? "done" : until(/\]\]>/, "]]>");
  }
  if (/^<![A-Z]/.test(trimmed)) {
    return />/.test(trimmed.slice(2)) ? "done" : until(/>/, ">");
  }
  if (/^<details(?=[\s>]|$)/i.test(trimmed)) {
    return /<\/details>/i.test(trimmed.slice(8))
      ? "done"
      : until(/<\/details>/i, "</details>");
  }
  if (
    new RegExp(`^</?(?:${HTML_BLOCK_TAGS})(?=[\\s>/]|$)`, "i").test(trimmed)
  ) {
    return blank();
  }
  // CommonMark HTML block type 7: a complete open or closing tag on a line by
  // itself starts a blank-terminated block. It cannot interrupt a paragraph.
  if (
    !previousLineParagraph &&
    STANDALONE_HTML_TAG.test(trimmed.replace(/[ \t]+$/, ""))
  ) {
    return blank();
  }
  return null;
}

function fencePrefixInfo(
  line: string,
  listIndents: number[],
  markerBase?: number,
  allowMarkers = true,
): { content: string; containerIndent: number; inContainer: boolean } | null {
  const match = allowMarkers
    ? line.match(/^([ \t]*)((?:(?:[-+*]|\d{1,9}[.)])[ \t]+)*)(.*)$/)
    : line.match(/^([ \t]*)(.*)$/);
  if (!match) return null;
  const lead = match[1] ?? "";
  const markers = allowMarkers ? (match[2] ?? "") : "";
  const content = allowMarkers ? (match[3] ?? "") : (match[2] ?? "");
  const leadIndent = indentationColumns(lead);
  const activeList =
    listIndents.length > 0 ? listIndents[listIndents.length - 1]! : 0;
  const base =
    markerBase ?? (activeList > 0 && leadIndent >= activeList ? activeList : 0);
  // A tab expands to the next four-column stop; a tab-indented line is an
  // indented code block, not a fence opener.
  if (leadIndent - base > 3) return null;
  if (markers.length > 0) {
    // Compute the list container's content column the same way as
    // `updateListContext`: excess padding after a marker belongs to the item
    // content, so four or more columns past the container make the line
    // indented code, not a fence opener.
    let prefix = lead;
    let containerIndent = base;
    const chunks = markers.match(/(?:[-+*]|\d{1,9}[.)])(?:[ \t]+|$)/g);
    for (const chunk of chunks ?? []) {
      const markerText = /^(?:[-+*]|\d{1,9}[.)])/.exec(chunk)?.[0] ?? chunk;
      const padding = chunk.slice(markerText.length);
      const markerStart = indentationColumns(prefix);
      const markerEnd = markerStart + markerText.length;
      const paddingColumns = indentationColumns(padding, markerEnd) - markerEnd;
      containerIndent =
        paddingColumns === 0 || paddingColumns > 4
          ? markerEnd + 1
          : markerEnd + paddingColumns;
      prefix += chunk;
    }
    const contentIndent = indentationColumns(lead + markers);
    if (contentIndent - containerIndent > 3) return null;
    return {
      content,
      containerIndent,
      inContainer: true,
    };
  }
  if (base > 0) {
    return {
      content,
      containerIndent: base,
      inContainer: true,
    };
  }
  return {
    content,
    containerIndent: leadIndent,
    inContainer: false,
  };
}

function matchFenceOpening(
  line: string,
  listIndents: number[] = [],
  markerBase?: number,
  allowMarkers = true,
): FenceState | null {
  const info = fencePrefixInfo(line, listIndents, markerBase, allowMarkers);
  if (!info) return null;
  const opening = info.content.match(/^(`{3,}|~{3,})(.*)$/);
  if (!opening?.[1]) return null;
  const marker = opening[1][0] as "`" | "~";
  if (marker === "`" && (opening[2] ?? "").includes("`")) return null;
  return {
    marker,
    length: opening[1].length,
    maxIndent: info.inContainer ? info.containerIndent + 3 : 3,
    ...(info.inContainer ? { containerIndent: info.containerIndent } : {}),
  };
}

function matchFenceClosing(line: string, fence: FenceState): boolean {
  const closing = line.match(/^([ \t]*)(`{3,}|~{3,})[ \t]*$/);
  if (!closing || !closing[2]) return false;
  const indent = indentationColumns(closing[1] ?? "");
  return (
    indent <= fence.maxIndent &&
    closing[2][0] === fence.marker &&
    closing[2].length >= fence.length
  );
}

function fenceContainerEnded(line: string, fence: FenceState): boolean {
  if (fence.containerIndent === undefined || line.trim() === "") return false;
  return leadingIndentColumns(line) < fence.containerIndent;
}

function firstContentAfterContainerPrefix(
  text: string,
  start: number,
  end: number,
): number {
  let k = start;
  for (;;) {
    while (k < end && (text[k] === " " || text[k] === "\t" || text[k] === "\r"))
      k++;
    if (k >= end) return -1;
    if (text[k] === ">") {
      k++;
      if (k < end && (text[k] === " " || text[k] === "\t")) k++;
      continue;
    }
    const marker = /^(?:[-+*]|\d{1,9}[.)])(?:[ \t]+|$)/.exec(
      text.slice(k, end),
    );
    if (marker) {
      k += marker[0].length;
      continue;
    }
    return k;
  }
}

/** Inline code spans stay inside one Markdown block: stop at blank lines or block openers. */
function continuesInlineCodeBlock(nextLine: string, baseIndent = 0): boolean {
  if (nextLine.trim() === "") return false;
  if (leadingIndentColumns(nextLine) - baseIndent >= 4) return true;
  const trimmed = nextLine.replace(/^[ \t]*/, "");
  if (/^(?:`{3,}|~{3,}|#{1,6}(?:[ \t]|$)|>|<!--)/.test(trimmed)) return false;
  if (/^(?:[-+*]|\d{1,9}[.)])(?:[ \t]+|$)/.test(trimmed)) return false;
  if (/^(?:=+|-+)[ \t]*$/.test(trimmed)) return false;
  if (
    new RegExp(
      `^</?(?:${HTML_BLOCK_TAGS}|pre|script|style|textarea|details)(?=[\\s>/]|$)`,
      "i",
    ).test(trimmed)
  )
    return false;
  return true;
}

/** Complete CriticMarkup spans blanked (newlines kept), so a delimiter scan does not read review text as Markdown. */
function maskCriticMarkupSpans(text: string, start = 0): string {
  const pairs: Array<[string, string]> = [
    ["{>>", "<<}"],
    ["{==", "==}"],
    ["{++", "++}"],
    ["{--", "--}"],
    ["{~~", "~~}"],
  ];
  let out: string[] | null = null;
  const masked = new Uint8Array(text.length);
  let fence: FenceState | null = null;
  let inHtmlComment = false;
  let htmlBlock: HtmlBlockState | null = null;
  const listIndents: number[] = [];
  let htmlCommentContainerIndent: number | undefined;
  let previousLineParagraph = false;
  const tableState = createTableState();
  const linkDefState = createLinkDefinitionState();
  let i = start;
  let atLineStart = true;
  while (i < text.length) {
    if (atLineStart) {
      const newline = text.indexOf("\n", i);
      const lineEnd = newline === -1 ? text.length : newline;
      const rawLine = text.slice(i, lineEnd);
      const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
      const nextLine = lineAfter(text, newline);
      const wasPreviousLineParagraph = previousLineParagraph;
      const activeIndent =
        listIndents.length > 0 ? listIndents[listIndents.length - 1]! : 0;
      previousLineParagraph = paragraphStateWithTables(
        tableState,
        linkDefState,
        line,
        wasPreviousLineParagraph,
        activeIndent,
        nextLine,
        fence !== null || inHtmlComment || htmlBlock !== null,
      );
      if (fence) {
        if (fenceContainerEnded(line, fence)) {
          fence = null;
        } else if (matchFenceClosing(line, fence)) {
          fence = null;
          previousLineParagraph = false;
          if (newline === -1) break;
          i = newline + 1;
          atLineStart = true;
          continue;
        } else {
          previousLineParagraph = false;
          if (newline === -1) break;
          i = newline + 1;
          atLineStart = true;
          continue;
        }
      }
      if (inHtmlComment) {
        if (
          htmlCommentContainerIndent !== undefined &&
          line.trim() !== "" &&
          leadingIndentColumns(line) < htmlCommentContainerIndent
        ) {
          inHtmlComment = false;
          htmlCommentContainerIndent = undefined;
        } else {
          if (line.includes("-->")) {
            inHtmlComment = false;
            htmlCommentContainerIndent = undefined;
          }
          previousLineParagraph = false;
          if (newline === -1) break;
          i = newline + 1;
          atLineStart = true;
          continue;
        }
      }
      if (htmlBlock) {
        if (htmlBlock.kind === "blank") {
          if (
            htmlBlock.containerIndent !== undefined &&
            line.trim() !== "" &&
            leadingIndentColumns(line) < htmlBlock.containerIndent
          ) {
            htmlBlock = null;
          } else {
            if (line.trim() === "") htmlBlock = null;
            previousLineParagraph = false;
            if (newline === -1) break;
            i = newline + 1;
            atLineStart = true;
            continue;
          }
        } else if (
          htmlBlock.containerIndent !== undefined &&
          line.trim() !== "" &&
          leadingIndentColumns(line) < htmlBlock.containerIndent
        ) {
          htmlBlock = null;
        } else {
          if (htmlBlock.end.test(line)) htmlBlock = null;
          previousLineParagraph = false;
          if (newline === -1) break;
          i = newline + 1;
          atLineStart = true;
          continue;
        }
      }
      if (htmlOpenerText(line).startsWith("<!--")) {
        const commentOrderedInterrupt =
          wasPreviousLineParagraph &&
          isNonInterruptingOrderedMarker(line) &&
          leadingIndentColumns(line) >=
            (listIndents[listIndents.length - 1] ?? 0);
        const commentBase = updateListContext(
          listIndents,
          line,
          wasPreviousLineParagraph,
        );
        const commentPrefix = fencePrefixInfo(
          line,
          listIndents,
          commentBase,
          !commentOrderedInterrupt,
        );
        if (
          commentPrefix &&
          commentPrefix.content.replace(/^[ \t]*/, "").startsWith("<!--")
        ) {
          if (!line.includes("-->")) {
            inHtmlComment = true;
            htmlCommentContainerIndent = commentPrefix.inContainer
              ? commentPrefix.containerIndent
              : undefined;
          }
          previousLineParagraph = false;
          if (newline === -1) break;
          i = newline + 1;
          atLineStart = true;
          continue;
        }
      }
      const orderedInterrupt =
        wasPreviousLineParagraph &&
        isNonInterruptingOrderedMarker(line) &&
        leadingIndentColumns(line) >=
          (listIndents[listIndents.length - 1] ?? 0);
      const listBase = updateListContext(
        listIndents,
        line,
        wasPreviousLineParagraph,
      );
      const startedHtml = htmlBlockStart(
        line,
        listIndents,
        wasPreviousLineParagraph,
        listBase,
        !orderedInterrupt,
      );
      if (startedHtml === "done") {
        previousLineParagraph = false;
        if (newline === -1) break;
        i = newline + 1;
        atLineStart = true;
        continue;
      }
      if (startedHtml) {
        htmlBlock = startedHtml;
        previousLineParagraph = false;
        if (newline === -1) break;
        i = newline + 1;
        atLineStart = true;
        continue;
      }
      const opening = matchFenceOpening(
        line,
        listIndents,
        listBase,
        !orderedInterrupt,
      );
      if (opening) {
        fence = opening;
        previousLineParagraph = false;
        if (newline === -1) break;
        i = newline + 1;
        atLineStart = true;
        continue;
      }
      atLineStart = false;
    }
    const c = text[i] as string;
    if (c === "`") {
      let backslashes = 0;
      while (i - backslashes - 1 >= 0 && text[i - backslashes - 1] === "\\")
        backslashes++;
      if (backslashes % 2 === 1) {
        i++;
        atLineStart = false;
        continue;
      }
      let run = 0;
      while (i + run < text.length && text[i + run] === "`") run++;
      let j = i + run;
      let close = -1;
      const inlineBaseIndent =
        listIndents.length > 0 ? listIndents[listIndents.length - 1]! : 0;
      while (j < text.length) {
        if (text[j] === "\n") {
          const nextStart = j + 1;
          const nextEnd = text.indexOf("\n", nextStart);
          let nextLine = text.slice(
            nextStart,
            nextEnd === -1 ? text.length : nextEnd,
          );
          if (nextLine.endsWith("\r")) nextLine = nextLine.slice(0, -1);
          if (!continuesInlineCodeBlock(nextLine, inlineBaseIndent)) break;
          j++;
          continue;
        }
        if (text[j] === "`") {
          let other = 0;
          while (j + other < text.length && text[j + other] === "`") other++;
          if (other === run) {
            close = j;
            break;
          }
          j += other;
        } else {
          j++;
        }
      }
      if (close !== -1) {
        i = close + run;
        atLineStart = i === 0 || text[i - 1] === "\n";
        continue;
      }
      i += run;
      atLineStart = i === 0 || text[i - 1] === "\n";
      continue;
    }
    if (c === "{") {
      const pair = pairs.find(([open]) => text.startsWith(open, i));
      if (pair) {
        const close = text.indexOf(pair[1], i + 3);
        if (close !== -1) {
          const end = close + pair[1].length;
          if (!out) out = text.split("");
          for (let k = i; k < end; k++) {
            if (
              out[k] !== "\n" &&
              out[k] !== "\r" &&
              out[k] !== " " &&
              out[k] !== "\t"
            ) {
              out[k] = " ";
            }
            masked[k] = 1;
          }
          i = end;
          atLineStart = i === 0 || text[i - 1] === "\n";
          continue;
        }
      }
    }
    i++;
    atLineStart = i > 0 && text[i - 1] === "\n";
  }
  if (!out) return text;
  // A leading span still forms a paragraph line: keep its original context opaque but nonblank.
  let scanLine = 0;
  while (scanLine < out.length) {
    const newline = out.indexOf("\n", scanLine);
    const lineEnd = newline === -1 ? out.length : newline;
    const firstContent = firstContentAfterContainerPrefix(
      text,
      scanLine,
      lineEnd,
    );
    if (firstContent !== -1 && masked[firstContent]) {
      out[firstContent] = "x";
    }
    if (newline === -1) break;
    scanLine = newline + 1;
  }
  return out.join("");
}
function findYamlEndmatterDelimiterMatches(
  text: string,
  start = 0,
): {
  matches: Array<{ index: number; length: number }>;
  openFence: FenceState | null;
  openHtmlComment: boolean;
  openHtmlCommentContainerIndent: number | undefined;
  openHtmlBlock: HtmlBlockState | null;
} {
  const scan = maskCriticMarkupSpans(text, start);
  const matches: Array<{ index: number; length: number }> = [];
  let fence: FenceState | null = null;
  let inHtmlComment = false;
  let htmlBlock: HtmlBlockState | null = null;
  const listIndents: number[] = [];
  let htmlCommentContainerIndent: number | undefined;
  let lineStart = start;
  let previousLineParagraph = false;
  const tableState = createTableState();
  const linkDefState = createLinkDefinitionState();

  while (lineStart <= scan.length) {
    const newline = scan.indexOf("\n", lineStart);
    const lineEnd = newline === -1 ? scan.length : newline;
    const rawLine = scan.slice(lineStart, lineEnd);
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    const nextLine = lineAfter(scan, newline);
    const wasPreviousLineParagraph = previousLineParagraph;
    const activeIndent =
      listIndents.length > 0 ? listIndents[listIndents.length - 1]! : 0;
    previousLineParagraph = paragraphStateWithTables(
      tableState,
      linkDefState,
      line,
      wasPreviousLineParagraph,
      activeIndent,
      nextLine,
      fence !== null || inHtmlComment || htmlBlock !== null,
    );

    let closedFenceLine = false;
    if (fence) {
      if (fenceContainerEnded(line, fence)) {
        // The list container ends before the fence can close: the dedented line
        // is outside the list and may open a new fence of its own.
        fence = null;
      } else if (matchFenceClosing(line, fence)) {
        fence = null;
        previousLineParagraph = false;
        closedFenceLine = true;
      } else {
        previousLineParagraph = false;
        if (newline === -1) break;
        lineStart = newline + 1;
        continue;
      }
    }

    if (!fence && !closedFenceLine) {
      let skipLine = false;
      if (inHtmlComment) {
        if (
          htmlCommentContainerIndent !== undefined &&
          line.trim() !== "" &&
          leadingIndentColumns(line) < htmlCommentContainerIndent
        ) {
          // The list container that held the HTML comment ended, so the
          // comment ends with it and the dedented line is scanned normally.
          inHtmlComment = false;
          htmlCommentContainerIndent = undefined;
        } else if (line.includes("-->")) {
          inHtmlComment = false;
          htmlCommentContainerIndent = undefined;
          // The closing line is still comment content; do not scan it as
          // Markdown (for example a `~~~ -->` line must not open a fence).
          skipLine = true;
        } else {
          // Interior lines of an HTML comment are not Markdown.
          skipLine = true;
        }
      }
      if (!skipLine && !inHtmlComment) {
        if (htmlBlock) {
          if (htmlBlock.kind === "blank") {
            if (
              htmlBlock.containerIndent !== undefined &&
              line.trim() !== "" &&
              leadingIndentColumns(line) < htmlBlock.containerIndent
            ) {
              // The list container that held the blank-terminated HTML block
              // ended, so the block ends with it and the dedented line is
              // scanned normally.
              htmlBlock = null;
            } else {
              if (line.trim() === "") htmlBlock = null;
              skipLine = true;
            }
          } else if (
            htmlBlock.containerIndent !== undefined &&
            line.trim() !== "" &&
            leadingIndentColumns(line) < htmlBlock.containerIndent
          ) {
            // The list container that held the raw HTML block ended, so the
            // block ends with it and the dedented line is scanned normally.
            htmlBlock = null;
          } else if (htmlBlock.end.test(line)) {
            htmlBlock = null;
            skipLine = true;
          } else {
            skipLine = true;
          }
        }
        if (!skipLine && !htmlBlock) {
          let htmlCommentLine = false;
          if (htmlOpenerText(line).startsWith("<!--")) {
            const commentOrderedInterrupt =
              wasPreviousLineParagraph &&
              isNonInterruptingOrderedMarker(line) &&
              leadingIndentColumns(line) >=
                (listIndents[listIndents.length - 1] ?? 0);
            const commentBase = updateListContext(
              listIndents,
              line,
              wasPreviousLineParagraph,
            );
            const commentPrefix = fencePrefixInfo(
              line,
              listIndents,
              commentBase,
              !commentOrderedInterrupt,
            );
            if (
              commentPrefix &&
              commentPrefix.content.replace(/^[ \t]*/, "").startsWith("<!--")
            ) {
              htmlCommentLine = true;
              if (!line.includes("-->")) {
                inHtmlComment = true;
                htmlCommentContainerIndent = commentPrefix.inContainer
                  ? commentPrefix.containerIndent
                  : undefined;
              }
              skipLine = true;
            }
          }
          if (!htmlCommentLine) {
            const orderedInterrupt =
              wasPreviousLineParagraph &&
              isNonInterruptingOrderedMarker(line) &&
              leadingIndentColumns(line) >=
                (listIndents[listIndents.length - 1] ?? 0);
            const listBase = updateListContext(
              listIndents,
              line,
              wasPreviousLineParagraph,
            );
            const started = htmlBlockStart(
              line,
              listIndents,
              wasPreviousLineParagraph,
              listBase,
              !orderedInterrupt,
            );
            if (started === "done") {
              skipLine = true;
            } else if (started) {
              htmlBlock = started;
            } else {
              const opening = matchFenceOpening(
                line,
                listIndents,
                listBase,
                !orderedInterrupt,
              );
              if (opening) {
                fence = opening;
              } else if (
                (lineStart > start || start > 0) &&
                /^---[ \t]*$/.test(line)
              ) {
                const contentLength = rawLine.endsWith("\r")
                  ? rawLine.length - 1
                  : rawLine.length;
                matches.push({
                  index: lineStart - 1,
                  length: contentLength + 1,
                });
              }
            }
          }
        }
      }
      if (skipLine || inHtmlComment || htmlBlock) {
        previousLineParagraph = false;
      }
    }

    if (newline === -1) break;
    lineStart = newline + 1;
  }

  return {
    matches,
    openFence: fence,
    openHtmlComment: inHtmlComment,
    openHtmlCommentContainerIndent: inHtmlComment
      ? htmlCommentContainerIndent
      : undefined,
    openHtmlBlock: htmlBlock,
  };
}

function isYamlFrontmatterDelimiter(line: string): boolean {
  return /^(?:---|\.\.\.)[ \t]*$/.test(line.replace(/\r$/, ""));
}

function findYamlFrontmatterBodyStart(markdown: string): number {
  const opening = markdown.match(/^---[ \t]*(?:\r\n|\n)/);
  if (!opening) return 0;

  const contentStart = opening[0].length;
  let lineStart = contentStart;
  while (lineStart < markdown.length) {
    const newline = markdown.indexOf("\n", lineStart);
    const lineEnd = newline === -1 ? markdown.length : newline + 1;
    const line = markdown.slice(
      lineStart,
      newline === -1 ? lineEnd : lineEnd - 1,
    );
    if (isYamlFrontmatterDelimiter(line)) {
      // A leading rule with no closing delimiter must not swallow the YAML
      // endmatter opener that the writer appends later.
      if (
        isReviewEndmatterOpener(markdown, lineStart) &&
        !isValidYamlFrontmatterContent(markdown.slice(contentStart, lineStart))
      ) {
        lineStart = lineEnd;
        continue;
      }
      let bodyStart = lineEnd;
      while (bodyStart < markdown.length) {
        const blankNewline = markdown.indexOf("\n", bodyStart);
        const blankEnd =
          blankNewline === -1 ? markdown.length : blankNewline + 1;
        const blankLine = markdown.slice(
          bodyStart,
          blankNewline === -1 ? blankEnd : blankEnd - 1,
        );
        if (blankLine.replace(/\r$/, "").trim() !== "") break;
        bodyStart = blankEnd;
      }
      return bodyStart;
    }
    lineStart = lineEnd;
  }

  return 0;
}

function findFinalYamlEndmatter(
  markdown: string,
): { raw: string; yaml: string; offset: number } | null {
  const { matches } = findYamlEndmatterDelimiterMatches(
    markdown,
    findYamlFrontmatterBodyStart(markdown),
  );
  const last = matches.at(-1);
  if (!last) return null;

  // A trailing `---` with only whitespace after it closes the endmatter.
  // Use the block before it, without the closing delimiter, as the endmatter.
  const afterLast = markdown.slice(last.index + last.length);
  const closing = afterLast.trim() === "";
  const match = closing ? matches.at(-2) : last;
  if (!match) return null;

  // Keep the newline before the closing delimiter: it belongs to the YAML
  // payload (significant for `|+`/`>+`), so only the `---` line is removed.
  const raw = closing
    ? markdown.slice(match.index, last.index + 1)
    : markdown.slice(match.index);
  return {
    raw,
    yaml: raw.replace(/^\n---[ \t]*\r?\n/, ""),
    offset: match.index,
  };
}

function readEndmatterEntries(value: unknown): Map<string, YamlMetadataEntry> {
  const entries = new Map<string, YamlMetadataEntry>();
  if (!isPlainObject(value)) return entries;

  for (const [id, entry] of Object.entries(value)) {
    if (!isPlainObject(entry)) continue;
    entries.set(id, entry as YamlMetadataEntry);
  }

  return entries;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function hydrateMetadataAttrs(
  metadata: Metadata | null,
  endmatter: RoughdraftEndmatter,
  kind: "comment" | "suggestion",
): Map<string, string> {
  const attrs = new Map(metadata?.attrs ?? []);
  if (metadata?.kind !== "reference") return attrs;

  const id = attrs.get("id");
  const entry =
    kind === "comment"
      ? endmatter.comments.get(id ?? "")
      : endmatter.suggestions.get(id ?? "");
  if (!entry) return attrs;

  for (const [key, value] of Object.entries(entry)) {
    if (typeof value === "string") {
      attrs.set(key, value);
    }
  }
  if (id) attrs.set("id", id);
  return attrs;
}

function validateEndmatterEntry(
  id: string,
  entry: YamlMetadataEntry,
  offset: number,
  addDiagnostic: (
    severity: RfmDiagnosticSeverity,
    code: string,
    message: string,
    offset: number,
  ) => void,
  isReply: boolean,
): void {
  for (const attribute of ["by", "at"] as const) {
    if (typeof entry[attribute] !== "string" || !entry[attribute]) {
      addDiagnostic(
        "error",
        `missing-endmatter-${attribute}`,
        `Missing required YAML endmatter attribute \`${attribute}\` for \`${id}\`.`,
        offset,
      );
    }
  }

  if (typeof entry.at === "string" && !isValidDateTime(entry.at)) {
    addDiagnostic(
      "error",
      "invalid-endmatter-at",
      `YAML endmatter attribute \`at\` for \`${id}\` must be an ISO 8601 date-time.`,
      offset,
    );
  }

  if (isReply && !entry.re) {
    addDiagnostic(
      "error",
      "missing-reply-target",
      `YAML endmatter reply \`${id}\` must include \`re\`.`,
      offset,
    );
  }
}

function writeRoughdraftEndmatter(
  markdown: string,
  endmatter: {
    comments: Map<string, YamlMetadataEntry>;
    suggestions: Map<string, YamlMetadataEntry>;
  },
): string {
  const existing = parseRoughdraftEndmatter(markdown);
  const body =
    existing.offset === null
      ? markdown.replace(/\s*$/, "\n")
      : markdown.slice(0, existing.offset).replace(/\s*$/, "\n");
  const data: Record<string, unknown> = { ...(existing.data ?? {}) };
  if (endmatter.comments.size > 0) {
    data.comments = Object.fromEntries(endmatter.comments);
  } else {
    delete data.comments;
  }
  if (endmatter.suggestions.size > 0) {
    data.suggestions = Object.fromEntries(endmatter.suggestions);
  } else {
    delete data.suggestions;
  }

  let closing = "";
  const {
    openFence,
    openHtmlComment,
    openHtmlCommentContainerIndent,
    openHtmlBlock,
  } = findYamlEndmatterDelimiterMatches(
    body,
    findYamlFrontmatterBodyStart(body),
  );
  if (openFence) {
    const indent = " ".repeat(openFence.containerIndent ?? 0);
    closing = `${indent}${openFence.marker.repeat(openFence.length)}\n`;
  } else if (openHtmlComment) {
    const indent = " ".repeat(openHtmlCommentContainerIndent ?? 0);
    closing = `${indent}-->\n`;
  } else if (openHtmlBlock?.kind === "until") {
    const indent = " ".repeat(openHtmlBlock.containerIndent ?? 0);
    closing = `${indent}${openHtmlBlock.close}\n`;
  }

  return `${body}${closing}\n---\n${stringifyYaml(data)}`;
}

function isEndmatterBackedItem(markdown: string, item: RfmReviewItem): boolean {
  return markdown.slice(item.offset, item.endOffset).includes(`{#${item.id}}`);
}

function skipSpaces(markdown: string, offset: number): number {
  let cursor = offset;
  while (markdown[cursor] === " " || markdown[cursor] === "\t") {
    cursor += 1;
  }
  return cursor;
}

function looksLikeMetadata(markdown: string, offset: number): boolean {
  const close = markdown.indexOf("}", offset + 1);
  if (close === -1) return false;

  const content = markdown.slice(offset + 1, close);
  return /\b(?:id|by|at|re)\b/.test(content);
}

function serializeMetadataAttributes(attrs: Record<string, string>): string {
  return `{${Object.entries(attrs)
    .map(([key, value]) => `${key}="${escapeMetadataAttributeValue(value)}"`)
    .join(" ")}}`;
}

function escapeMetadataAttributeValue(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
}

function nextCommentId(items: RfmReviewItem[]): string {
  let maxId = 0;

  for (const item of items) {
    const match = item.id.match(/^c(\d+)$/);
    if (!match) continue;

    const parsed = Number.parseInt(match[1] ?? "0", 10);
    maxId = Math.max(maxId, parsed);
  }

  return `c${maxId + 1}`;
}

function findCanonicalMetadataStart(
  markdown: string,
  itemEndOffset: number,
): number | null {
  let cursor = itemEndOffset - 1;

  while (cursor >= 0) {
    if (markdown[cursor] !== "{") {
      cursor -= 1;
      continue;
    }

    const parsed = parseCanonicalMetadata(markdown, cursor);
    if (parsed?.endOffset === itemEndOffset) {
      return cursor;
    }

    cursor -= 1;
  }

  return null;
}

function isValidDateTime(value: string): boolean {
  return dateTimePattern.test(value) && !Number.isNaN(Date.parse(value));
}

import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
