import { tables, taskListItems } from "@joplin/turndown-plugin-gfm";
import { marked } from "marked";
import TurndownService from "turndown";
import { parse as parseYaml } from "yaml";

export const rawMarkdownBlockAttribute = "data-markdown-raw-block";

export interface MarkdownOptions {
  resolveFileUrl?: (path: string) => string | null;
  resolveLinkUrl?: (path: string) => string | null;
}

export interface YamlFrontmatterSplit {
  frontmatter: string | null;
  body: string;
}

export interface YamlDocumentMetadataSplit {
  frontmatter: string | null;
  body: string;
  endmatter: string | null;
}

function isExternalUrl(path: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith("//");
}

function isInPageAnchor(path: string): boolean {
  return path.startsWith("#");
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function encodeRawMarkdownBlock(markdown: string): string {
  return encodeURIComponent(markdown);
}

export function decodeRawMarkdownBlock(encoded: string): string {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return encoded;
  }
}

function createRawMarkdownBlock(markdown: string): string {
  return `<div ${rawMarkdownBlockAttribute}="${escapeHtml(
    encodeRawMarkdownBlock(markdown),
  )}"></div>\n`;
}

function protectRawHtmlBlocks(markdown: string): string {
  return markdown
    .replace(
      /^[ \t]*<details\b[\s\S]*?<\/details>[ \t]*(?:\r?\n|$)/gim,
      (raw) => createRawMarkdownBlock(raw),
    )
    .replace(/^[ \t]*<!--[\s\S]*?-->[ \t]*(?:\r?\n|$)/gm, (raw) =>
      createRawMarkdownBlock(raw),
    );
}

function protectIndentedCodeAfterLists(markdown: string): string {
  return markdown.replace(
    /^(?:[-*+]|\d+[.)]) [^\r\n]*(?:\r?\n)[ \t]*(?:\r?\n)(?:(?: {4}|\t)[^\r\n]*(?:\r?\n|$))+/gm,
    (raw) => createRawMarkdownBlock(raw),
  );
}

function codeSpanContainsPipe(value: string): boolean {
  return /`[^`\n]*\|[^`\n]*`/.test(value);
}

function protectPipeSensitiveTables(markdown: string): string {
  const lines = markdown.match(/[^\r\n]*(?:\r?\n|$)/g) ?? [];
  const output: string[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const nextLine = lines[index + 1] ?? "";

    if (
      !line.includes("|") ||
      !/^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(nextLine)
    ) {
      output.push(line);
      continue;
    }

    const tableLines = [line, nextLine];
    index += 2;

    while (index < lines.length) {
      const row = lines[index] ?? "";
      if (!row.trim() || !row.includes("|")) break;
      tableLines.push(row);
      index += 1;
    }

    const raw = tableLines.join("");
    const needsProtection = raw.includes("\\|") || codeSpanContainsPipe(raw);
    output.push(needsProtection ? createRawMarkdownBlock(raw) : raw);
    index -= 1;
  }

  return output.join("");
}

export function protectRichTextRoundTripMarkdown(markdown: string): string {
  return protectPipeSensitiveTables(
    protectIndentedCodeAfterLists(protectRawHtmlBlocks(markdown)),
  );
}

function normalizeMarkdownPath(path: string): string {
  if (path.startsWith("./") || path.startsWith("../")) return path;
  return `./${path.replace(/^\/+/, "")}`;
}

function tableHasUnsupportedMarkdownContent(table: HTMLTableElement): boolean {
  return Boolean(
    table.querySelector(
      "blockquote, h1, h2, h3, h4, h5, h6, hr, ol, pre, table, ul",
    ),
  );
}

function getFirstTableRow(table: HTMLTableElement): HTMLTableRowElement | null {
  return table.rows.length > 0 ? table.rows[0] : null;
}

function isHeaderTableRow(row: HTMLTableRowElement | null): boolean {
  if (!row || row.cells.length === 0) return false;

  return Array.from(row.cells).every((cell) => cell.tagName === "TH");
}

function isMarkdownTableDivider(line: string | undefined): boolean {
  return Boolean(line && /^\|?(?:\s*:?-{3,}:?\s*\|)+\s*$/.test(line));
}

function markdownTableDividerForCell(cell: HTMLTableCellElement): string {
  const alignment = (
    cell.getAttribute("align") ||
    cell.style.textAlign ||
    ""
  ).toLowerCase();

  if (alignment === "left") return ":---";
  if (alignment === "right") return "---:";
  if (alignment === "center") return ":---:";

  return "---";
}

function markdownTableDividerForRow(row: HTMLTableRowElement): string {
  const dividers = Array.from(row.cells).map(markdownTableDividerForCell);
  return `| ${dividers.join(" | ")} |`;
}

function resolveRenderedUrl(
  path: string,
  resolveFileUrl?: MarkdownOptions["resolveFileUrl"],
) {
  if (isExternalUrl(path) || isInPageAnchor(path)) return path;
  return resolveFileUrl?.(path) ?? path;
}

function isYamlFrontmatterDelimiter(line: string): boolean {
  return /^(?:---|\.\.\.)[ \t]*$/.test(line.replace(/\r$/, ""));
}

function isReviewEndmatterMap(value: unknown): boolean {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function hasDocumentLevelComment(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;

  return Object.values(value as Record<string, unknown>).some(
    (entry) =>
      Boolean(entry) &&
      typeof entry === "object" &&
      !Array.isArray(entry) &&
      typeof (entry as Record<string, unknown>).body === "string" &&
      typeof (entry as Record<string, unknown>).by === "string" &&
      typeof (entry as Record<string, unknown>).at === "string" &&
      typeof (entry as Record<string, unknown>).re !== "string",
  );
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

function isRoughdraftReviewEndmatter(endmatter: string): boolean {
  const yamlText = endmatter.replace(/^---[ \t]*(?:\r\n|\n)/, "");
  let parsed: unknown;

  try {
    parsed = parseYaml(yamlText);
  } catch {
    return false;
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return false;
  }

  const record = parsed as Record<string, unknown>;
  return (
    isReviewEndmatterMap(record.comments) ||
    isReviewEndmatterMap(record.suggestions)
  );
}

export function splitYamlFrontmatter(markdown: string): YamlFrontmatterSplit {
  const openingDelimiter = markdown.match(/^---[ \t]*(?:\r\n|\n)/);
  if (!openingDelimiter) return { frontmatter: null, body: markdown };

  const contentStart = openingDelimiter[0].length;
  let lineStart = contentStart;

  while (lineStart < markdown.length) {
    const nextLineBreak = markdown.indexOf("\n", lineStart);
    const lineEnd = nextLineBreak === -1 ? markdown.length : nextLineBreak + 1;
    const line = markdown.slice(
      lineStart,
      nextLineBreak === -1 ? lineEnd : lineEnd - 1,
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
        const blankLineBreak = markdown.indexOf("\n", bodyStart);
        const blankLineEnd =
          blankLineBreak === -1 ? markdown.length : blankLineBreak + 1;
        const blankLine = markdown.slice(
          bodyStart,
          blankLineBreak === -1 ? blankLineEnd : blankLineEnd - 1,
        );

        if (blankLine.replace(/\r$/, "").trim() !== "") break;
        bodyStart = blankLineEnd;
      }

      return {
        frontmatter: markdown.slice(0, bodyStart),
        body: markdown.slice(bodyStart),
      };
    }

    lineStart = lineEnd;
  }

  return { frontmatter: null, body: markdown };
}

export function prependYamlFrontmatter(
  markdown: string,
  frontmatter?: string | null,
): string {
  return frontmatter ? `${frontmatter}${markdown}` : markdown;
}

/**
 * Find `---` line delimiters outside fenced code blocks. A fence that is never
 * closed runs to EOF, so a YAML example in it is not mistaken for endmatter.
 */
interface FenceState {
  marker: "`" | "~";
  length: number;
  maxIndent: number;
  /** Column where the list container's content starts, when the fence opened in a list item. */
  containerIndent?: number;
}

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
  const activeIndent = listIndents[listIndents.length - 1] ?? 0;
  if (line.trim() === "") return activeIndent;
  const indent = leadingIndentColumns(line);
  if (
    allowLazyContinuation &&
    listIndents.length > 0 &&
    isLazyParagraphContinuation(line, listIndents[listIndents.length - 1]!)
  ) {
    return activeIndent;
  }
  // A setext underline (`Heading` then `-`) is paragraph text, not an empty
  // list item; it must not open a container for following fences.
  if (
    allowLazyContinuation &&
    isSetextUnderline(line, listIndents[listIndents.length - 1] ?? 0)
  ) {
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
  // A thematic break (`- - -`, `* * *`) is not a list marker.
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
): Array<{ index: number; length: number }> {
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
              } else if (lineStart > start && /^---[ \t]*$/.test(line)) {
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

  return matches;
}

export function splitYamlDocumentMetadata(
  markdown: string,
): YamlDocumentMetadataSplit {
  const { frontmatter, body } = splitYamlFrontmatter(markdown);
  const matches = findYamlEndmatterDelimiterMatches(body);
  const last = matches.at(-1);

  if (!last) {
    return { frontmatter, body, endmatter: null };
  }

  // A trailing `---` with only whitespace after it closes the endmatter. The
  // block between it and the previous delimiter is the endmatter; keep the
  // canonical form without the closing delimiter.
  const afterLast = body.slice(last.index + last.length);
  const closing = afterLast.trim() === "";
  const match = closing ? matches.at(-2) : last;
  if (!match) {
    return { frontmatter, body, endmatter: null };
  }

  // Keep the newline before the closing delimiter: it belongs to the YAML
  // payload (significant for `|+`/`>+`), so only the `---` line is removed.
  const endmatter = closing
    ? body.slice(match.index, last.index + 1)
    : body.slice(match.index);
  const candidate = endmatter.replace(/^\n/, "");

  const precedingBody = body.slice(0, match.index);
  if (!isRoughdraftReviewEndmatter(candidate)) {
    return { frontmatter, body, endmatter: null };
  }
  if (!precedingBody.includes("{#")) {
    const yamlText = candidate.replace(/^---[ \t]*(?:\r\n|\n)/, "");
    const parsed = parseYaml(yamlText) as Record<string, unknown> | null;
    if (!hasDocumentLevelComment(parsed?.comments)) {
      return { frontmatter, body, endmatter: null };
    }
  }

  return {
    frontmatter,
    body: body.slice(0, match.index).replace(/\s*$/, "\n"),
    endmatter: candidate,
  };
}

export function appendYamlEndmatter(
  markdown: string,
  endmatter?: string | null,
): string {
  return endmatter
    ? `${markdown.replace(/\s*$/, "\n")}\n${endmatter}`
    : markdown;
}

export function createMarkedRenderer(options?: MarkdownOptions) {
  const renderer = new marked.Renderer();
  const baseRenderer = new marked.Renderer();
  const resolveFileUrl = options?.resolveFileUrl;
  const resolveLinkUrl = options?.resolveLinkUrl;

  renderer.code = ({ text, lang, escaped }) => {
    const language = (lang || "").match(/\S+/)?.[0];
    const content = escaped ? text : escapeHtml(text);
    const classAttr = language
      ? ` class="language-${escapeHtml(language)}"`
      : "";

    return `<pre><code${classAttr}>${content}</code></pre>\n`;
  };

  renderer.link = function ({ href, title, tokens, raw }) {
    const rawHref = href || "";
    const renderedHref = resolveRenderedUrl(
      rawHref,
      (path) => resolveLinkUrl?.(path) ?? resolveFileUrl?.(path) ?? null,
    );
    const text = this.parser.parseInline(tokens);
    const titleAttr = title ? ` title="${escapeHtml(title)}"` : "";
    const markdownSrcAttr = ` data-markdown-src="${escapeHtml(rawHref)}"`;
    const autolinkAttr =
      !title && raw?.startsWith("<") && raw.endsWith(">")
        ? ' data-markdown-autolink="true"'
        : "";
    const externalAttr =
      isExternalUrl(rawHref) && !rawHref.startsWith("mailto:")
        ? ' target="_blank" rel="noreferrer noopener"'
        : "";

    return `<a href="${escapeHtml(renderedHref)}"${titleAttr}${markdownSrcAttr}${autolinkAttr}${externalAttr}>${text}</a>`;
  };

  renderer.image = ({ href, title, text }) => {
    const rawHref = href || "";
    const renderedHref = resolveRenderedUrl(rawHref, resolveFileUrl);
    const alt = text || "";
    const titleAttr = title ? ` title="${escapeHtml(title)}"` : "";
    const markdownSrcAttr = ` data-markdown-src="${escapeHtml(rawHref)}"`;

    return `<img src="${escapeHtml(renderedHref)}" alt="${escapeHtml(alt)}"${titleAttr}${markdownSrcAttr}>`;
  };

  renderer.list = function (token) {
    const hasTaskItems = token.items.some((item) => item.task);
    if (!hasTaskItems) {
      return baseRenderer.list.call(this, token);
    }

    const items = token.items
      .map((item) => {
        const checked = item.checked ? "true" : "false";
        const inner = this.parser.parse(item.tokens, false);
        return `<li data-type="taskItem" data-checked="${checked}"><label><input type="checkbox"${
          item.checked ? ' checked="checked"' : ""
        }><span></span></label><div>${inner}</div></li>`;
      })
      .join("");

    return `<ul data-type="taskList">${items}</ul>`;
  };

  return renderer;
}

export function createTurndownService(): TurndownService {
  const service = new TurndownService({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
    bulletListMarker: "-",
    blankReplacement(_content, node) {
      if (node.hasAttribute(rawMarkdownBlockAttribute)) {
        return `\n\n${decodeRawMarkdownBlock(
          node.getAttribute(rawMarkdownBlockAttribute) ?? "",
        ).trimEnd()}\n\n`;
      }

      return (node as HTMLElement & { isBlock?: boolean }).isBlock
        ? "\n\n"
        : "";
    },
  });

  service.use(tables as Parameters<TurndownService["use"]>[0]);
  service.use(taskListItems as Parameters<TurndownService["use"]>[0]);

  service.addRule("compactListItem", {
    filter: "li",
    replacement(content, node, options) {
      const trimmed = content
        .replace(/^\n+/, "")
        .replace(/\n+$/, "\n")
        .replace(/\n/gm, "\n  ");

      let prefix = `${options.bulletListMarker} `;
      const parent = node.parentNode;
      if (parent && parent.nodeName === "OL") {
        const start = (parent as HTMLOListElement).getAttribute("start");
        const index = Array.prototype.indexOf.call(parent.children, node);
        prefix = `${start ? Number(start) + index : index + 1}. `;
      }

      return (
        prefix +
        trimmed +
        (node.nextSibling && !/\n$/.test(trimmed) ? "\n" : "")
      );
    },
  });

  service.addRule("tiptapHeaderTable", {
    filter(node) {
      if (node.tagName !== "TABLE") return false;

      const table = node as HTMLTableElement;
      return (
        !tableHasUnsupportedMarkdownContent(table) &&
        isHeaderTableRow(getFirstTableRow(table))
      );
    },
    replacement(content, node) {
      const table = node as HTMLTableElement;
      const headerRow = getFirstTableRow(table);
      if (!headerRow) return content;

      const lines = content.replace(/\n+/g, "\n").trim().split("\n");
      if (lines.length === 0) return content;

      if (!isMarkdownTableDivider(lines[1])) {
        lines.splice(1, 0, markdownTableDividerForRow(headerRow));
      }

      const captionContent = table.caption?.textContent || "";
      const caption = captionContent ? `${captionContent}\n\n` : "";

      return `\n\n${caption}${lines.join("\n")}\n\n`;
    },
  });

  // We own the markdown parser and want stable round-trips without doubled escapes.
  service.escape = (value: string) => value;

  service.addRule("markdownAwareLinks", {
    filter: "a",
    replacement(content, node) {
      const element = node as HTMLAnchorElement;
      const href =
        element.getAttribute("data-markdown-src") ||
        element.getAttribute("href") ||
        "";
      const normalizedHref =
        isExternalUrl(href) || isInPageAnchor(href)
          ? href
          : normalizeMarkdownPath(href);
      const title = element.getAttribute("title");
      const titleMarkdown = title
        ? ` "${title.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`
        : "";

      if (
        element.getAttribute("data-markdown-autolink") === "true" &&
        !titleMarkdown
      ) {
        return href.startsWith("mailto:")
          ? `<${href.slice("mailto:".length)}>`
          : `<${normalizedHref}>`;
      }

      return `[${content}](${normalizedHref}${titleMarkdown})`;
    },
  });

  service.addRule("markdownAwareImages", {
    filter: "img",
    replacement(_content, node) {
      const element = node as HTMLImageElement;
      const src =
        element.getAttribute("data-markdown-src") ||
        element.getAttribute("src") ||
        "";
      const normalizedSrc = isExternalUrl(src)
        ? src
        : normalizeMarkdownPath(src);
      const alt = element.getAttribute("alt") || "";
      const title = element.getAttribute("title");
      const titleMarkdown = title
        ? ` "${title.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`
        : "";
      return `![${alt}](${normalizedSrc}${titleMarkdown})`;
    },
  });

  service.addRule("markdownStrikethrough", {
    filter: (node) =>
      node.nodeName === "DEL" ||
      node.nodeName === "S" ||
      node.nodeName === "STRIKE",
    replacement(content) {
      return `~~${content}~~`;
    },
  });

  service.addRule("rawMarkdownBlock", {
    filter: (node) =>
      node.nodeType === 1 &&
      (node as HTMLElement).hasAttribute(rawMarkdownBlockAttribute),
    replacement(_content, node) {
      const encoded =
        (node as HTMLElement).getAttribute(rawMarkdownBlockAttribute) ?? "";
      return `\n\n${decodeRawMarkdownBlock(encoded).trimEnd()}\n\n`;
    },
  });

  return service;
}

const turndown = createTurndownService();

/**
 * Collapse runs of 3+ newlines to 2 and remove the blank line that
 * Turndown inserts before/after ATX headings.  This keeps block
 * separation where it matters (between consecutive paragraphs) while
 * producing a more compact output that round-trips with fewer
 * gratuitous whitespace changes.
 */
export function normalizeBlockSpacing(md: string): string {
  let normalized = md.replace(/\n{3,}/g, "\n\n");
  // Remove blank line immediately before a heading.
  normalized = normalized.replace(/\n\n(#{1,6} )/g, "\n$1");
  // Remove blank line immediately after a heading line.
  normalized = normalized.replace(/(^#{1,6} [^\n]+)\n\n/gm, "$1\n");
  return normalized;
}

export function toMarkdown(html: string): string {
  return normalizeBlockSpacing(`${turndown.turndown(html).trimEnd()}\n`);
}

export function toHtml(markdown: string, options?: MarkdownOptions): string {
  return marked.parse(markdown, {
    async: false,
    gfm: true,
    renderer: createMarkedRenderer(options),
  }) as string;
}
