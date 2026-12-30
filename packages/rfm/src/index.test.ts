import { describe, expect, it } from "vitest";
import {
  appendRoughdraftDocumentComment,
  appendRoughdraftReply,
  extractRoughdraftReviewIndex,
  markRoughdraftResolved,
  validateRoughdraftMarkdown,
} from "./index";

function codes(markdown: string): string[] {
  return validateRoughdraftMarkdown(markdown).diagnostics.map(
    (diagnostic) => diagnostic.code,
  );
}

describe("validateRoughdraftMarkdown", () => {
  it("accepts valid comments, anchored comments, and suggestions", () => {
    const result = validateRoughdraftMarkdown(
      [
        'Please revisit {==this sentence==}{>>Needs a source.<<}{id="c1" by="user" at="2026-04-28T12:00:00.000Z"}.',
        'Add {++one concrete example++}{id="s1" by="AI" at="2026-04-28T12:05:00.000Z"}.',
        'Use {~~rough~>specific~~}{id="s2" by="user" at="2026-04-28T12:07:00.000Z"} wording.',
      ].join("\n"),
    );

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.summary).toMatchObject({
      comments: 1,
      suggestions: 2,
      legacyMetadata: 0,
    });
  });

  it("accepts root comments and suggestions backed by YAML endmatter", () => {
    const result = validateRoughdraftMarkdown(
      [
        "Please revisit {==this sentence==}{>>Needs a source.<<}{#c1}.",
        "Add {++one concrete example++}{#s1}.",
        "",
        "---",
        "comments:",
        "  c1:",
        "    by: user",
        '    at: "2026-04-28T12:00:00.000Z"',
        "suggestions:",
        "  s1:",
        "    by: AI",
        '    at: "2026-04-28T12:05:00.000Z"',
        "",
      ].join("\n"),
    );

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.summary).toMatchObject({
      comments: 1,
      suggestions: 1,
    });
  });

  it("does not validate CriticMarkup-looking text inside YAML endmatter bodies", () => {
    const result = validateRoughdraftMarkdown(
      [
        "Please revisit {==this sentence==}{>>Needs a source.<<}{#c1}.",
        "",
        "---",
        "comments:",
        "  c1:",
        "    by: user",
        '    at: "2026-04-28T12:00:00.000Z"',
        "  c2:",
        "    body: Contains {++not a live suggestion++} in the reply.",
        "    by: AI",
        '    at: "2026-04-28T12:05:00.000Z"',
        "    re: c1",
        "",
      ].join("\n"),
    );

    expect(result.ok).toBe(true);
    expect(result.diagnostics).toEqual([]);
    expect(result.summary).toMatchObject({
      comments: 2,
      suggestions: 0,
    });
  });

  it("reports the RFM 0.2 format version", () => {
    expect(validateRoughdraftMarkdown("").version).toBe("0.2");
  });

  it("reports a missing YAML endmatter entry for compact references", () => {
    expect(codes("{>>Needs metadata<<}{#c1}\n")).toContain(
      "missing-endmatter-entry",
    );
  });

  it("accepts body-only endmatter comments as document-level feedback", () => {
    const result = validateRoughdraftMarkdown(
      [
        "{>>Root<<}{#c1}",
        "",
        "---",
        "comments:",
        "  c1:",
        "    by: user",
        '    at: "2026-04-28T12:00:00.000Z"',
        "  c2:",
        "    body: Reply without parent",
        "    by: AI",
        '    at: "2026-04-28T12:01:00.000Z"',
        "",
      ].join("\n"),
    );

    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.summary).toMatchObject({ comments: 2 });
  });

  it("ignores review markers inside fenced code blocks and inline code spans", () => {
    const result = validateRoughdraftMarkdown(
      [
        "```md",
        "This is {>>not a comment<<}.",
        "This is {++not a suggestion++}.",
        "```",
        "Literal `{>>not a comment<<}` text.",
      ].join("\n"),
    );

    expect(result.ok).toBe(true);
    expect(result.diagnostics).toEqual([]);
    expect(result.summary).toMatchObject({
      comments: 0,
      suggestions: 0,
    });
  });

  it("does not treat fenced YAML examples as invalid review endmatter", () => {
    const result = validateRoughdraftMarkdown(
      [
        "Doc",
        "",
        "```yaml",
        "---",
        "comments:",
        "  c1:",
        "    by: user",
        '    at: "2026-04-28T12:00:00.000Z"',
        "```",
        "",
      ].join("\n"),
    );

    expect(result.ok).toBe(true);
    expect(result.diagnostics).toEqual([]);
    expect(result.summary).toMatchObject({
      comments: 0,
      suggestions: 0,
    });
  });

  it("does not treat ordinary final comments sections as review endmatter without compact references", () => {
    const result = validateRoughdraftMarkdown(
      [
        "Release notes",
        "",
        "---",
        "comments:",
        "  c1:",
        "    by: docs",
        '    at: "not review metadata"',
        "",
      ].join("\n"),
    );

    expect(result.ok).toBe(true);
    expect(result.diagnostics).toEqual([]);
    expect(result.summary).toMatchObject({
      comments: 0,
      suggestions: 0,
    });
  });

  it("accepts document-level comments backed only by YAML endmatter", () => {
    const result = validateRoughdraftMarkdown(
      [
        "# Draft",
        "",
        "---",
        "comments:",
        "  c1:",
        "    body: Please address the risk section.",
        "    by: user",
        '    at: "2026-05-24T12:00:00.000Z"',
        "",
      ].join("\n"),
    );

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.summary).toMatchObject({
      comments: 1,
      suggestions: 0,
    });
  });

  it("reports missing canonical metadata attributes", () => {
    expect(codes("{>>Needs metadata<<}\n")).toEqual([
      "missing-metadata-id",
      "missing-metadata-by",
      "missing-metadata-at",
    ]);
  });

  it("reports invalid timestamps", () => {
    expect(
      codes('{>>Bad time<<}{id="c1" by="user" at="yesterday"}\n'),
    ).toContain("invalid-metadata-at");
  });

  it("reports unclosed review markers", () => {
    expect(codes("{++unfinished\n")).toEqual(["unclosed-addition"]);
    expect(codes("{--unfinished\n")).toEqual(["unclosed-deletion"]);
    expect(codes("{~~old text\n")).toEqual(["unclosed-substitution"]);
  });

  it("reports duplicate ids across comments and suggestions", () => {
    expect(
      codes(
        [
          '{>>First<<}{id="c1" by="user" at="2026-04-28T12:00:00.000Z"}',
          '{++Second++}{id="c1" by="user" at="2026-04-28T12:01:00.000Z"}',
        ].join("\n"),
      ),
    ).toContain("duplicate-id");
  });

  it("reports self replies as errors and missing reply targets as warnings", () => {
    const result = validateRoughdraftMarkdown(
      [
        '{>>Self<<}{id="c1" by="user" at="2026-04-28T12:00:00.000Z" re="c1"}',
        '{>>Missing parent<<}{id="c2" by="user" at="2026-04-28T12:01:00.000Z" re="missing"}',
      ].join("\n"),
    );

    expect(result.errors.map((diagnostic) => diagnostic.code)).toContain(
      "self-reply",
    );
    expect(result.warnings.map((diagnostic) => diagnostic.code)).toContain(
      "missing-reply-target",
    );
    expect(result.ok).toBe(false);
  });

  it("accepts legacy metadata with a warning", () => {
    const result = validateRoughdraftMarkdown(
      "{>>Legacy<<}{@id:c1; by:AI; at:2026-04-28T12:00:00.000Z@}\n",
    );

    expect(result.ok).toBe(true);
    expect(result.warnings.map((diagnostic) => diagnostic.code)).toEqual([
      "legacy-metadata",
    ]);
    expect(result.summary.legacyMetadata).toBe(1);
  });

  it("reports CRLF source locations with one-based line and column", () => {
    const result = validateRoughdraftMarkdown(
      "First line\r\n{>>Needs metadata<<}\r\n",
    );

    expect(result.errors[0]).toMatchObject({
      line: 2,
      column: 1,
    });
  });
});

describe("extractRoughdraftReviewIndex", () => {
  it("extracts comments, anchored comments, replies, and suggestions", () => {
    const index = extractRoughdraftReviewIndex(
      [
        'Please revisit {==this sentence==}{>>Needs a source.<<}{id="c1" by="user" at="2026-04-28T12:00:00.000Z"}.',
        '{>>I added one.<<}{id="c2" by="AI" at="2026-04-28T12:02:00.000Z" re="c1"}',
        'Add {++one concrete example++}{id="s1" by="AI" at="2026-04-28T12:05:00.000Z"}.',
        'Use {~~rough~>specific~~}{id="s2" by="user" at="2026-04-28T12:07:00.000Z"} wording.',
      ].join("\n"),
    );

    expect(index.summary).toMatchObject({
      comments: 1,
      replies: 1,
      suggestions: 2,
      unresolved: 4,
    });
    expect(index.items.map((item) => [item.id, item.kind])).toEqual([
      ["c1", "comment"],
      ["c2", "reply"],
      ["s1", "suggestion"],
      ["s2", "suggestion"],
    ]);
    expect(index.items[0]).toMatchObject({
      anchorText: "this sentence",
      author: "user",
      line: 1,
      column: 35,
      text: "Needs a source.",
    });
    expect(index.items[3]).toMatchObject({
      suggestionKind: "substitution",
      originalText: "rough",
      replacementText: "specific",
    });
  });

  it("extracts equivalent review items from YAML endmatter metadata", () => {
    const index = extractRoughdraftReviewIndex(
      [
        "Please revisit {==this sentence==}{>>Needs a source.<<}{#c1}.",
        "Add {++one concrete example++}{#s1}.",
        "",
        "---",
        "comments:",
        "  c1:",
        "    by: user",
        '    at: "2026-04-28T12:00:00.000Z"',
        "  c2:",
        "    body: I added one.",
        "    by: AI",
        '    at: "2026-04-28T12:02:00.000Z"',
        "    re: c1",
        "suggestions:",
        "  s1:",
        "    by: AI",
        '    at: "2026-04-28T12:05:00.000Z"',
        "    status: resolved",
        "",
      ].join("\n"),
    );

    expect(index.summary).toMatchObject({
      comments: 1,
      replies: 1,
      suggestions: 1,
      unresolved: 2,
    });
    expect(index.items.map((item) => [item.id, item.kind])).toEqual([
      ["c1", "comment"],
      ["s1", "suggestion"],
      ["c2", "reply"],
    ]);
    expect(index.items[0]).toMatchObject({
      anchorText: "this sentence",
      author: "user",
      text: "Needs a source.",
    });
    expect(index.items[2]).toMatchObject({
      parentId: "c1",
      author: "AI",
      text: "I added one.",
    });
  });

  it("extracts document-level comments backed only by YAML endmatter", () => {
    const index = extractRoughdraftReviewIndex(
      [
        "# Draft",
        "",
        "---",
        "comments:",
        "  c1:",
        "    body: Please address the risk section.",
        "    by: user",
        '    at: "2026-05-24T12:00:00.000Z"',
        "",
      ].join("\n"),
    );

    expect(index.summary).toMatchObject({
      comments: 1,
      replies: 0,
      suggestions: 0,
      unresolved: 1,
    });
    expect(index.items[0]).toMatchObject({
      id: "c1",
      kind: "comment",
      parentId: null,
      author: "user",
      createdAt: "2026-05-24T12:00:00.000Z",
      text: "Please address the risk section.",
    });
  });

  it("does not extract CriticMarkup-looking text inside YAML endmatter bodies", () => {
    const index = extractRoughdraftReviewIndex(
      [
        "Please revisit {==this sentence==}{>>Needs a source.<<}{#c1}.",
        "",
        "---",
        "comments:",
        "  c1:",
        "    by: user",
        '    at: "2026-04-28T12:00:00.000Z"',
        "  c2:",
        "    body: Contains {++not a live suggestion++} in the reply.",
        "    by: AI",
        '    at: "2026-04-28T12:05:00.000Z"',
        "    re: c1",
        "",
      ].join("\n"),
    );

    expect(index.version).toBe("0.2");
    expect(index.summary).toMatchObject({
      comments: 1,
      replies: 1,
      suggestions: 0,
    });
    expect(index.items.map((item) => [item.id, item.kind])).toEqual([
      ["c1", "comment"],
      ["c2", "reply"],
    ]);
    expect(index.items[1]).toMatchObject({
      text: "Contains {++not a live suggestion++} in the reply.",
    });
  });

  it("preserves literal CriticMarkup inside inline code and fenced code blocks", () => {
    const index = extractRoughdraftReviewIndex(
      [
        "```md",
        '{>>not a comment<<}{id="c1" by="user" at="2026-04-28T12:00:00.000Z"}',
        "```",
        'Literal `{++not a suggestion++}{id="s1" by="AI" at="2026-04-28T12:01:00.000Z"}` text.',
      ].join("\n"),
    );

    expect(index.items).toEqual([]);
    expect(index.summary).toMatchObject({
      comments: 0,
      replies: 0,
      suggestions: 0,
      unresolved: 0,
    });
  });

  it("uses only the final YAML block as Roughdraft endmatter", () => {
    const index = extractRoughdraftReviewIndex(
      [
        "Intro",
        "",
        "---",
        "",
        "Please revisit {==this sentence==}{>>Needs a source.<<}{#c1}.",
        "",
        "---",
        "comments:",
        "  c1:",
        "    by: user",
        '    at: "2026-04-28T12:00:00.000Z"',
        "",
      ].join("\n"),
    );

    expect(index.items).toHaveLength(1);
    expect(index.items[0]).toMatchObject({
      id: "c1",
      author: "user",
    });
  });
});

describe("RFM mutation helpers", () => {
  it("appends a reply without rewriting unrelated Markdown", () => {
    const markdown =
      '# Plan\n\nKeep {==this claim==}{>>Needs proof<<}{id="c1" by="user" at="2026-04-28T12:00:00.000Z"} as written.\n';

    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "AI",
      at: "2026-04-28T12:10:00.000Z",
      message: "Added a citation in the next paragraph.",
    });

    expect(updated).toBe(
      '# Plan\n\nKeep {==this claim==}{>>Needs proof<<}{id="c1" by="user" at="2026-04-28T12:00:00.000Z"}{>>Added a citation in the next paragraph.<<}{id="c2" by="AI" at="2026-04-28T12:10:00.000Z" re="c1"} as written.\n',
    );
  });

  it("appends a reply to YAML endmatter without adding inline reply markup", () => {
    const markdown = [
      "# Plan",
      "",
      "Keep {==this claim==}{>>Needs proof<<}{#c1} as written.",
      "",
      "---",
      "workflow:",
      "  owner: editorial",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "",
    ].join("\n");

    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "AI",
      at: "2026-04-28T12:10:00.000Z",
      message: "Added a citation in the next paragraph.",
    });

    expect(updated).not.toContain("{>>Added a citation");
    expect(updated).toContain("workflow:\n  owner: editorial");
    expect(updated).toContain("body: Added a citation in the next paragraph.");
    expect(extractRoughdraftReviewIndex(updated).items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "c2",
          kind: "reply",
          parentId: "c1",
        }),
      ]),
    );
  });

  it("appends a document-level comment to YAML endmatter with the next comment id", () => {
    const output = appendRoughdraftDocumentComment(
      [
        "# Draft",
        "",
        "Needs {==support==}{>>Add a source<<}{#c1}.",
        "",
        "---",
        "comments:",
        "  c1:",
        "    by: user",
        '    at: "2026-04-28T12:00:00.000Z"',
        "workflow:",
        "  owner: editorial",
        "",
      ].join("\n"),
      {
        message: "Please address the risk section.",
        author: "user",
        at: "2026-05-24T12:00:00.000Z",
      },
    );

    expect(output).toContain("workflow:\n  owner: editorial");
    expect(output).toContain("  c2:");
    expect(output).toContain("    body: Please address the risk section.");
    expect(output).toContain("    by: user");
    expect(output).toContain("    at: 2026-05-24T12:00:00.000Z");
  });

  it("rejects reply text that would close CriticMarkup early", () => {
    const markdown =
      '{>>Needs proof<<}{id="c1" by="user" at="2026-04-28T12:00:00.000Z"}\n';

    expect(() =>
      appendRoughdraftReply(markdown, {
        parentId: "c1",
        id: "c2",
        author: "AI",
        at: "2026-04-28T12:10:00.000Z",
        message: "This closes early <<} and corrupts the thread.",
      }),
    ).toThrow(/CriticMarkup close delimiter/);
  });

  it("marks a target resolved without changing unrelated markup", () => {
    const markdown =
      'Add {++one example++}{id="s1" by="AI" at="2026-04-28T12:05:00.000Z"} and keep {>>open question<<}{id="c1" by="user" at="2026-04-28T12:06:00.000Z"}.\n';

    const updated = markRoughdraftResolved(markdown, {
      targetId: "s1",
      summary: "Accepted in draft.",
    });

    expect(updated).toBe(
      'Add {++one example++}{id="s1" by="AI" at="2026-04-28T12:05:00.000Z" status="resolved" resolved="Accepted in draft."} and keep {>>open question<<}{id="c1" by="user" at="2026-04-28T12:06:00.000Z"}.\n',
    );
  });

  it("marks an endmatter-backed target resolved in YAML", () => {
    const markdown = [
      "Add {++one example++}{#s1}.",
      "",
      "---",
      "workflow:",
      "  owner: editorial",
      "suggestions:",
      "  s1:",
      "    by: AI",
      '    at: "2026-04-28T12:05:00.000Z"',
      "",
    ].join("\n");

    const updated = markRoughdraftResolved(markdown, {
      targetId: "s1",
      summary: "Accepted in draft.",
    });

    expect(updated).toContain("status: resolved");
    expect(updated).toContain("resolved: Accepted in draft.");
    expect(updated).toContain("workflow:\n  owner: editorial");
    expect(extractRoughdraftReviewIndex(updated).items[0]).toMatchObject({
      id: "s1",
      status: "resolved",
    });
  });
});

describe("YAML endmatter with a closing delimiter", () => {
  const closed = [
    "Please revisit {==this sentence==}{>>Needs a source.<<}{#c1}.",
    "",
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "  c2:",
    "    body: Reply text",
    "    by: AI",
    '    at: "2026-04-28T12:01:00.000Z"',
    "    re: c1",
    "---",
    "",
  ].join("\n");

  it("validates and indexes the endmatter without treating it as body text", () => {
    const result = validateRoughdraftMarkdown(closed);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.summary).toMatchObject({ comments: 2, suggestions: 0 });
  });

  it("rewrites replies in canonical form without the closing delimiter", () => {
    const updated = appendRoughdraftReply(closed, {
      parentId: "c1",
      message: "Another reply",
      at: "2026-04-28T12:02:00.000Z",
    });

    expect(updated).toContain("body: Another reply");
    expect(updated).toContain("re: c1");
    expect(updated.match(/^---$/gm)).toHaveLength(1);
    expect(updated).not.toContain("comments:\n  c1: by: user");
  });
});

describe("YAML endmatter blocks with trailing whitespace", () => {
  it("keeps a |+ block scalar payload intact when closing delimiter is removed", () => {
    const markdown = [
      "# Draft",
      "",
      "---",
      "comments:",
      "  c1:",
      "    body: |+",
      "      Reply  ",
      "    by: AI",
      '    at: "2026-04-28T12:01:00.000Z"',
      "",
      "",
      "---",
      "",
    ].join("\n");

    const result = validateRoughdraftMarkdown(markdown);
    expect(result.ok).toBe(true);
    expect(result.summary).toMatchObject({ comments: 1 });
  });
});

describe("ordinary body sections around horizontal rules", () => {
  it("keeps the body when appending a document comment", () => {
    const markdown = [
      "# Heading",
      "",
      "---",
      "",
      "Compact refs: `{#c1}`.",
      "",
      "---",
      "",
    ].join("\n");

    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Overall note.",
      author: "user",
      at: "2026-12-27T13:00:00.000Z",
    });

    expect(updated).toContain("Compact refs: `{#c1}`.");
    expect(updated).toContain("body: Overall note.");
    expect(updated).toContain("by: user");
  });

  it("ignores delimiters inside an EOF-terminated fenced YAML example", () => {
    const markdown = [
      "# Doc",
      "",
      "```yaml",
      "---",
      "comments:",
      "  c1:",
      '    body: "Example {#c1}"',
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const result = validateRoughdraftMarkdown(markdown);
    expect(result.ok).toBe(true);
    expect(result.diagnostics).toEqual([]);
    expect(result.summary).toMatchObject({ comments: 0, suggestions: 0 });
    expect(extractRoughdraftReviewIndex(markdown).items).toEqual([]);
  });
});

describe("YAML endmatter after list-container fences", () => {
  const markdown = [
    "Please revisit {==this sentence==}{>>Needs a source.<<}{#c1}.",
    "",
    "- ~~~text",
    "  example line",
    "  ~~~",
    "",
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ].join("\n");

  it("indexes the endmatter after a closed fence in a list item", () => {
    const result = validateRoughdraftMarkdown(markdown);
    expect(result.ok).toBe(true);
    expect(result.summary).toMatchObject({ comments: 1, suggestions: 0 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
  });

  it("appends a document comment without reusing the endmatter comment", () => {
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Overall note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });

    expect(updated.match(/^---$/gm)).toHaveLength(1);
    expect(updated).toContain("c1:");
    expect(updated).toContain("c2:");
  });
});

describe("YAML endmatter after frontmatter with a fence literal", () => {
  const markdown = [
    "---",
    "title: Example",
    "fence: |",
    "  ~~~",
    "---",
    "",
    "# Draft",
    "",
    "Please revisit {==this sentence==}{>>Needs a source.<<}{#c1}.",
    "",
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ].join("\n");

  it("ignores frontmatter YAML when scanning review fences and endmatter", () => {
    const validation = validateRoughdraftMarkdown(markdown);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 1, suggestions: 0 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
  });

  it("appends a document comment without adding a second metadata block", () => {
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Overall note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });

    expect(updated.match(/^---$/gm)).toHaveLength(3);
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(updated).toContain("c1:");
    expect(updated).toContain("c2:");
  });
});

describe("YAML endmatter when list-container fences end implicitly or are not fences", () => {
  it("ends a fenced block when its list container ends", () => {
    const markdown = [
      "Please revisit {==this sentence==}{>>Needs a source.<<}{#c1}.",
      "",
      "- ~~~text",
      "  example line",
      "",
      "Unindented paragraph.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const result = validateRoughdraftMarkdown(markdown);
    expect(result.ok).toBe(true);
    expect(result.summary).toMatchObject({ comments: 1, suggestions: 0 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Overall note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(updated).toContain("c2:");
  });

  it("treats a tab-indented fence example as an indented code block", () => {
    const markdown = [
      "Please revisit {==this sentence==}{>>Needs a source.<<}{#c1}.",
      "",
      "\t~~~text",
      "\texample line",
      "\t~~~",
      "",
      "---",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const result = validateRoughdraftMarkdown(markdown);
    expect(result.ok).toBe(true);
    expect(result.summary).toMatchObject({ comments: 1, suggestions: 0 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Overall note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(updated).toContain("c2:");
  });

  it("ignores literal fence lines inside HTML comments", () => {
    const markdown = [
      "<!--",
      "~~~text",
      "example line",
      "-->",
      "",
      "---",
      "comments:",
      "  c1:",
      "    body: Overall note.",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const result = validateRoughdraftMarkdown(markdown);
    expect(result.ok).toBe(true);
    expect(result.summary).toMatchObject({ comments: 1, suggestions: 0 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Another note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(updated).toContain("c2:");
  });
});

describe("YAML endmatter after column-zero closing fences", () => {
  const markdown = [
    "Please revisit {==this sentence==}{>>Needs a source.<<}{#c1}.",
    "",
    "```text",
    "example line",
    "```",
    "",
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ].join("\n");

  it("indexes the endmatter after a column-zero closing fence", () => {
    const result = validateRoughdraftMarkdown(markdown);
    expect(result.ok).toBe(true);
    expect(result.summary).toMatchObject({ comments: 1, suggestions: 0 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
  });

  it("appends a document comment without reusing the endmatter comment", () => {
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Overall note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });

    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(updated).toContain("c1:");
    expect(updated).toContain("c2:");
  });
});

describe("YAML endmatter directly after frontmatter", () => {
  const markdown = ["---", "title: Example", "---", ""].join("\n");

  it("indexes a document comment appended to a frontmatter-only file", () => {
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Overall note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });

    expect(updated).toContain("comments:");
    expect(
      extractRoughdraftReviewIndex(updated).items.map((item) => item.id),
    ).toEqual(["c1"]);
  });

  it("merges a second document comment into the same metadata block", () => {
    const first = appendRoughdraftDocumentComment(markdown, {
      message: "First note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });
    const second = appendRoughdraftDocumentComment(first, {
      message: "Second note.",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
    });

    expect(second.match(/^comments:$/gm)).toHaveLength(1);
    expect(
      extractRoughdraftReviewIndex(second).items.map((item) => item.id),
    ).toEqual(["c1", "c2"]);
  });
});

describe("YAML endmatter after a list-container fence ends at a column-zero fence", () => {
  const markdown = [
    "Intro paragraph.",
    "",
    "- ~~~text",
    "  example line",
    "~~~",
    "---",
    "comments:",
    "  c9:",
    "    body: Example only.",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ].join("\n");

  it("keeps the following YAML example in the body", () => {
    const result = validateRoughdraftMarkdown(markdown);
    expect(result.ok).toBe(true);
    expect(result.summary).toMatchObject({ comments: 0, suggestions: 0 });
    expect(extractRoughdraftReviewIndex(markdown).items).toEqual([]);
  });

  it("appends a new metadata block instead of merging into the fenced example", () => {
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Overall note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });

    expect(updated).toContain(
      "- ~~~text\n  example line\n~~~\n---\ncomments:\n  c9:",
    );
    expect(updated.match(/^comments:$/gm)).toHaveLength(2);
    expect(updated).toContain("  c9:");
    expect(updated).not.toContain(
      '  c9:\n    body: Example only.\n    by: user\n    at: "2026-04-28T12:00:00.000Z"\n  c1:',
    );
  });
});

describe("YAML endmatter after a continuation-line list fence", () => {
  const markdown = [
    "Please revisit {==this sentence==}{>>Needs a source.<<}{#c1}.",
    "",
    "- Example:",
    "",
    "  ~~~text",
    "  example line",
    "",
    "Unindented paragraph.",
    "",
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ].join("\n");

  it("ends a continuation-line fence when its list container ends", () => {
    const result = validateRoughdraftMarkdown(markdown);
    expect(result.ok).toBe(true);
    expect(result.summary).toMatchObject({ comments: 1, suggestions: 0 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
  });

  it("merges a second document comment into the existing metadata block", () => {
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Overall note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });

    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(updated).toContain("c1:");
    expect(updated).toContain("c2:");
  });
});

describe("YAML endmatter after an indented HTML-comment example", () => {
  const markdown = [
    "Please revisit {==this sentence==}{>>Needs a source.<<}{#c1}.",
    "",
    "    <!--",
    "example line",
    "",
    "Unindented paragraph.",
    "",
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ].join("\n");

  it("does not enter HTML-comment state from four-space indented code", () => {
    const result = validateRoughdraftMarkdown(markdown);
    expect(result.ok).toBe(true);
    expect(result.summary).toMatchObject({ comments: 1, suggestions: 0 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
  });

  it("merges a second document comment into the existing metadata block", () => {
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Overall note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });

    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(updated).toContain("c1:");
    expect(updated).toContain("c2:");
  });
});

describe("YAML endmatter after a raw HTML block containing a fence line", () => {
  const markdown = [
    "Please revisit {==this sentence==}{>>Needs a source.<<}{#c1}.",
    "",
    "<pre>",
    "~~~text",
    "example line",
    "</pre>",
    "",
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ].join("\n");

  it("ignores literal fence lines inside a raw HTML block", () => {
    const result = validateRoughdraftMarkdown(markdown);
    expect(result.ok).toBe(true);
    expect(result.summary).toMatchObject({ comments: 1, suggestions: 0 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
  });

  it("merges a second document comment into the existing metadata block", () => {
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Overall note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });

    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(updated).toContain("c1:");
    expect(updated).toContain("c2:");
  });

  it("ignores a fence line inside a details block", () => {
    const withDetails = [
      "Please revisit {==this sentence==}{>>Needs a source.<<}{#c1}.",
      "",
      "<details>",
      "~~~text",
      "</details>",
      "",
      "---",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const result = validateRoughdraftMarkdown(withDetails);
    expect(result.ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(withDetails).items.map((item) => item.id),
    ).toEqual(["c1"]);
  });
});

describe("YAML endmatter appended after an EOF-terminated fence", () => {
  const markdown = ["# Doc", "", "```text", "example line"].join("\n");

  it("closes the open fence before appending new endmatter", () => {
    const first = appendRoughdraftDocumentComment(markdown, {
      message: "Overall note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });

    expect(first).toContain("```text\nexample line\n```\n\n---\n");
    const validation = validateRoughdraftMarkdown(first);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 1, suggestions: 0 });
    expect(
      extractRoughdraftReviewIndex(first).items.map((item) => item.id),
    ).toEqual(["c1"]);

    const second = appendRoughdraftDocumentComment(first, {
      message: "Second note.",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
    });

    expect(second.match(/^```$/gm)).toHaveLength(1);
    expect(second.match(/^comments:$/gm)).toHaveLength(1);
    expect(
      extractRoughdraftReviewIndex(second).items.map((item) => item.id),
    ).toEqual(["c1", "c2"]);
  });
});

describe("review comments after a nested list-container fence", () => {
  const markdown = [
    "- First",
    "  - Second",
    "    - ~~~text",
    "      example line",
    "      ~~~",
    '      Please revisit {==this sentence==}{>>Needs a source.<<}{id="c1" by="user" at="2026-04-28T12:00:00.000Z"}.',
    "",
  ].join("\n");

  it("closes the nested fence and indexes the following comment", () => {
    const result = validateRoughdraftMarkdown(markdown);
    expect(result.ok).toBe(true);
    expect(result.summary).toMatchObject({ comments: 1, suggestions: 0 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
  });

  it("appends a reply to the comment after the nested fence", () => {
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Added a source.",
    });

    expect(updated).toContain(
      '{>>Added a source.<<}{id="c2" by="user" at="2026-04-28T12:06:00.000Z" re="c1"}',
    );
    expect(
      extractRoughdraftReviewIndex(updated).items.map((item) => item.id),
    ).toEqual(["c1", "c2"]);
  });
});

describe("YAML endmatter after a thematic break before an indented fence", () => {
  const markdown = [
    "Please revisit {==this sentence==}{>>Needs a source.<<}{#c1}.",
    "",
    "- - -",
    "",
    "  ~~~text",
    "unindented content",
    "  ~~~",
    "",
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ].join("\n");

  it("does not treat a thematic break as a list marker", () => {
    const result = validateRoughdraftMarkdown(markdown);
    expect(result.ok).toBe(true);
    expect(result.summary).toMatchObject({ comments: 1, suggestions: 0 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
  });

  it("merges a second document comment without reusing c1", () => {
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Overall note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });

    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(updated).toContain("c1:");
    expect(updated).toContain("c2:");
    expect(
      extractRoughdraftReviewIndex(updated).items.map((item) => item.id),
    ).toEqual(["c1", "c2"]);
  });
});

describe("notifications pass 52 masker and HTML closer indentation", () => {
  const endmatter = [
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ];

  it("rejects indented-code HTML openers in the masking pass", () => {
    const markdown = [
      "Intro.",
      "",
      "    <!--",
      "example line",
      "",
      "{>>Root",
      "~~~<<}{#c1}",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Done.",
    });
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(
      extractRoughdraftReviewIndex(updated).items.map((item) => item.id),
    ).toEqual(["c1", "c2"]);
  });

  it("indents generated HTML comment closers to their enclosing list", () => {
    const markdown = ["- <!--", "  unfinished comment"].join("\n");
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Overall note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });
    expect(updated).toContain("- <!--\n  unfinished comment\n  -->\n\n---\n");
    expect(updated).not.toContain("\n-->\n");
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
  });

  it("indents generated raw HTML closers to their enclosing list", () => {
    const markdown = ["- <pre>", "  unfinished block"].join("\n");
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Overall note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });
    expect(updated).toContain("- <pre>\n  unfinished block\n  </pre>\n\n---\n");
    expect(updated).not.toContain("\n</pre>\n");
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
  });
});

describe("YAML endmatter appended after an open HTML context", () => {
  it("closes an EOF-terminated HTML comment before appending new endmatter", () => {
    const markdown = ["# Doc", "", "<!--", "unfinished comment"].join("\n");
    const first = appendRoughdraftDocumentComment(markdown, {
      message: "Overall note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });

    expect(first).toContain("<!--\nunfinished comment\n-->\n\n---\n");
    const validation = validateRoughdraftMarkdown(first);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 1, suggestions: 0 });
    expect(
      extractRoughdraftReviewIndex(first).items.map((item) => item.id),
    ).toEqual(["c1"]);

    const second = appendRoughdraftDocumentComment(first, {
      message: "Second note.",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
    });

    expect(second.match(/^comments:$/gm)).toHaveLength(1);
    expect(
      extractRoughdraftReviewIndex(second).items.map((item) => item.id),
    ).toEqual(["c1", "c2"]);
  });

  it("closes an EOF-terminated raw HTML block before appending new endmatter", () => {
    const markdown = ["# Doc", "", "<pre>", "unfinished block"].join("\n");
    const first = appendRoughdraftDocumentComment(markdown, {
      message: "Overall note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });

    expect(first).toContain("<pre>\nunfinished block\n</pre>\n\n---\n");
    expect(
      extractRoughdraftReviewIndex(first).items.map((item) => item.id),
    ).toEqual(["c1"]);

    const second = appendRoughdraftDocumentComment(first, {
      message: "Second note.",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
    });

    expect(second.match(/^comments:$/gm)).toHaveLength(1);
    expect(
      extractRoughdraftReviewIndex(second).items.map((item) => item.id),
    ).toEqual(["c1", "c2"]);
  });

  it("closes an EOF-terminated details block before appending new endmatter", () => {
    const markdown = ["# Doc", "", "<details>", "unfinished details"].join(
      "\n",
    );
    const first = appendRoughdraftDocumentComment(markdown, {
      message: "Overall note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });

    expect(first).toContain(
      "<details>\nunfinished details\n</details>\n\n---\n",
    );
    expect(
      extractRoughdraftReviewIndex(first).items.map((item) => item.id),
    ).toEqual(["c1"]);
  });
  it("ends an HTML comment when its list container ends", () => {
    const markdown = [
      "- Item",
      "",
      "  <!--",
      "  comment in a list",
      "",
      "Unindented paragraph.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    body: Overall note.",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Second note.",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
    });
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(
      extractRoughdraftReviewIndex(updated).items.map((item) => item.id),
    ).toEqual(["c1", "c2"]);
  });
});

describe("YAML endmatter after list-container comment, raw HTML and lazy continuations", () => {
  const endmatter = [
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ];
  const endmatterWithBody = [
    "---",
    "comments:",
    "  c1:",
    "    body: Overall note.",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ];

  function expectSingleMergedBlock(markdown: string) {
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Second note.",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
    });
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(
      extractRoughdraftReviewIndex(updated).items.map((item) => item.id),
    ).toEqual(["c1", "c2"]);
  }

  it("skips the HTML-comment closing line before matching fences", () => {
    const markdown = [
      "Please revisit {==this sentence==}{>>Needs a source.<<}{#c1}.",
      "",
      "<!--",
      "~~~ -->",
      "",
      ...endmatter,
    ].join("\n");
    expectSingleMergedBlock(markdown);
  });

  it("ends raw HTML state when its list container ends", () => {
    const markdown = [
      "- Item",
      "  <pre>",
      "  example inside pre",
      "",
      "Unindented paragraph.",
      "",
      ...endmatterWithBody,
    ].join("\n");
    expectSingleMergedBlock(markdown);
  });

  it("preserves list context across lazy paragraph continuations", () => {
    const markdown = [
      "Please revisit {==this sentence==}{>>Needs a source.<<}{#c1}.",
      "",
      "- Item",
      "continued",
      "  ~~~text",
      "  example line",
      "",
      "Unindented paragraph.",
      "",
      ...endmatter,
    ].join("\n");
    expectSingleMergedBlock(markdown);
  });
});

describe("YAML endmatter after a closing block tag", () => {
  const endmatter = [
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ];

  it("treats a closing block tag as a blank-terminated HTML block", () => {
    const markdown = [
      "Please revisit {==this sentence==}{>>Needs a source.<<}{#c1}.",
      "",
      "</div>",
      "~~~text",
      "",
      ...endmatter,
    ].join("\n");

    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Second note.",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
    });
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(
      extractRoughdraftReviewIndex(updated).items.map((item) => item.id),
    ).toEqual(["c1", "c2"]);
  });
});

describe("lazy list continuation after non-paragraph blocks", () => {
  const endmatter = [
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ];

  it("ends the list after a heading item when an unindented paragraph follows", () => {
    const markdown = [
      "- # Heading",
      "Unindented paragraph.",
      "  ~~~text",
      "unindented content",
      "  ~~~",
      "  Please revisit {==this sentence==}{>>Needs a source.<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");

    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      message: "Reply text.",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
    });
    expect(updated).toContain("Reply text.");
  });
});

describe("stacked list marker containers", () => {
  const endmatter = [
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ];

  it("indexes an item after a fence in a stacked list prefix", () => {
    const markdown = [
      "- - Child",
      "    ~~~text",
      "    fence content",
      "  Please revisit {==this sentence==}{>>Needs a source.<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");

    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      message: "Reply text.",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
    });
    expect(updated).toContain("Reply text.");
  });
});

describe("scalar review sections", () => {
  it("rejects a scalar comments section instead of rewriting it", () => {
    const markdown = [
      'Please revisit {==this sentence==}{>>Needs a source.<<}{id="c1" by="user" at="2026-04-28T12:00:00.000Z"}.',
      "",
      "---",
      "comments: Keep this instruction.",
      "---",
      "",
    ].join("\n");
    const validation = validateRoughdraftMarkdown(markdown);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 1 });
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Overall note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });
    expect(updated).toContain("comments: Keep this instruction.");
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(
      extractRoughdraftReviewIndex(updated).items.map((item) => item.id),
    ).toEqual(["c1", "c2"]);
  });
});

describe("review scans after HTML comments", () => {
  it("indexes and replies to an inline comment after a fence-like comment line", () => {
    const markdown = [
      "<!--",
      "~~~text",
      "~~~ -->",
      'Please revisit {==this sentence==}{>>Needs a source.<<}{id="c1" by="user" at="2026-04-28T12:00:00.000Z"}.',
      "",
      "---",
      "comments:",
      "  c2:",
      "    body: Overall note.",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");
    const validation = validateRoughdraftMarkdown(markdown);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 2 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1", "c2"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c3",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Added a source.",
    });
    expect(
      extractRoughdraftReviewIndex(updated)
        .items.map((item) => item.id)
        .sort(),
    ).toEqual(["c1", "c2", "c3"]);
  });
});

describe("marker-only list items", () => {
  it("keeps endmatter after a fence in a marker-only list item", () => {
    const markdown = [
      "-",
      "  ~~~text",
      "  example line",
      "Unindented paragraph.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    body: Overall note.",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");
    const validation = validateRoughdraftMarkdown(markdown);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 1 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Second note.",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
    });
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(
      extractRoughdraftReviewIndex(updated).items.map((item) => item.id),
    ).toEqual(["c1", "c2"]);
  });
});

describe("YAML endmatter after an unmatched leading frontmatter opener", () => {
  const markdown = ["---", "# Doc", "", "Body.", ""].join("\n");

  it("indexes appended document comments outside the leading rule", () => {
    const first = appendRoughdraftDocumentComment(markdown, {
      message: "First note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });
    expect(first.match(/^---$/gm)).toHaveLength(2);
    const validation = validateRoughdraftMarkdown(first);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 1 });
    expect(
      extractRoughdraftReviewIndex(first).items.map((item) => item.id),
    ).toEqual(["c1"]);

    const second = appendRoughdraftDocumentComment(first, {
      message: "Second note.",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
    });
    expect(second.match(/^comments:$/gm)).toHaveLength(1);
    expect(
      extractRoughdraftReviewIndex(second).items.map((item) => item.id),
    ).toEqual(["c1", "c2"]);
  });
});

describe("list-container HTML context exits before closing tokens", () => {
  const endmatterExample = [
    "---",
    "comments:",
    "  c1:",
    "    body: Overall note.",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ];

  it("opens a top-level fence from a dedented comment closing line", () => {
    const markdown = ["- Item", "  <!--", "~~~ -->", ...endmatterExample].join(
      "\n",
    );
    const validation = validateRoughdraftMarkdown(markdown);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 0 });
    expect(extractRoughdraftReviewIndex(markdown).items).toEqual([]);
  });

  it("opens a top-level fence from a dedented raw HTML closing line", () => {
    const markdown = [
      "- Item",
      "  <pre>",
      "~~~ </pre>",
      ...endmatterExample,
    ].join("\n");
    const validation = validateRoughdraftMarkdown(markdown);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 0 });
    expect(extractRoughdraftReviewIndex(markdown).items).toEqual([]);
  });
});

describe("paragraph interruption rules for ordered list fences", () => {
  it("keeps an ordered marker that starts at 2 inside the paragraph", () => {
    const markdown = [
      "Intro paragraph.",
      "2. ~~~text",
      '   {>>Needs a source.<<}{id="c1" by="user" at="2026-04-28T12:00:00.000Z"}',
      "",
      "---",
      "comments:",
      "  c2:",
      "    body: Overall note.",
      "    by: user",
      '    at: "2026-04-28T12:05:00.000Z"',
      "---",
      "",
    ].join("\n");
    const validation = validateRoughdraftMarkdown(markdown);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 2 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1", "c2"]);

    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c3",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Added a source.",
    });
    expect(
      extractRoughdraftReviewIndex(updated)
        .items.map((item) => item.id)
        .sort(),
    ).toEqual(["c1", "c2", "c3"]);
  });
});

describe("YAML endmatter when frontmatter is followed by comments-prefixed text", () => {
  it("preserves the frontmatter closer and indexes later review items", () => {
    const markdown = [
      "---",
      "title: Notes",
      "---",
      "comments: intro.",
      "",
      "Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      "---",
      "",
      "More body.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");
    const validation = validateRoughdraftMarkdown(markdown);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 1 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Second note.",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
    });
    expect(updated).toContain("comments: intro.");
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(
      extractRoughdraftReviewIndex(updated).items.map((item) => item.id),
    ).toEqual(["c1", "c2"]);
  });
});

describe("YAML endmatter after a setext underline before a two-space fence", () => {
  it("does not treat the setext underline as an empty list item", () => {
    const markdown = [
      "Heading",
      "-",
      "",
      "  ~~~text",
      "unindented content",
      "  ~~~",
      "",
      "Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");
    const validation = validateRoughdraftMarkdown(markdown);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 1 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Done.",
    });
    expect(
      extractRoughdraftReviewIndex(updated)
        .items.map((item) => item.id)
        .sort(),
    ).toEqual(["c1", "c2"]);
  });
});

describe("YAML endmatter after excessive padding after a list marker", () => {
  it("normalizes the marker padding to a two-column content indent", () => {
    const markdown = [
      "-     indented code",
      "  ~~~text",
      "example line",
      "Unindented paragraph.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    body: Overall note.",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");
    const validation = validateRoughdraftMarkdown(markdown);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 1 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Second note.",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
    });
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(
      extractRoughdraftReviewIndex(updated).items.map((item) => item.id),
    ).toEqual(["c1", "c2"]);
  });
});

describe("ordered list sibling fences in an existing list", () => {
  it("allows a non-1 sibling marker and indexes the comment after its fence", () => {
    const markdown = [
      "- Parent",
      "  1. First",
      "  2. ~~~text",
      "     example",
      "     ~~~",
      "     Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");
    const validation = validateRoughdraftMarkdown(markdown);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 1 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Done.",
    });
    expect(
      extractRoughdraftReviewIndex(updated)
        .items.map((item) => item.id)
        .sort(),
    ).toEqual(["c1", "c2"]);
  });
});

describe("YAML endmatter after a tab that follows a list marker", () => {
  it("expands list-marker tabs from the marker's current column", () => {
    const markdown = [
      "-\tItem",
      "\t~~~text",
      "\t{==example==}{>>Inside code<<}{#c1}",
      "\t~~~",
      "Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");
    const validation = validateRoughdraftMarkdown(markdown);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 1 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Done.",
    });
    expect(updated).toContain("\t{==example==}{>>Inside code<<}{#c1}");
    expect(
      extractRoughdraftReviewIndex(updated)
        .items.map((item) => item.id)
        .sort(),
    ).toEqual(["c1", "c2"]);
  });
});

describe("YAML endmatter after a nested-list pre block", () => {
  it("measures HTML indentation relative to the active list container", () => {
    const markdown = [
      "- outer",
      "  - inner",
      "    <pre>",
      "    ~~~text",
      "    </pre>",
      "    Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");
    const validation = validateRoughdraftMarkdown(markdown);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 1 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Done.",
    });
    expect(
      extractRoughdraftReviewIndex(updated)
        .items.map((item) => item.id)
        .sort(),
    ).toEqual(["c1", "c2"]);
  });
});

describe("YAML endmatter after a standalone inline-tag HTML block", () => {
  it("recognizes a standalone span line as a blank-terminated HTML block", () => {
    const markdown = [
      "<span>",
      "~~~text",
      "",
      "Body paragraph.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    body: Overall note.",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");
    const result = validateRoughdraftMarkdown(markdown);
    expect(result.ok).toBe(true);
    expect(result.summary).toMatchObject({ comments: 1, suggestions: 0 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Second note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(updated).toContain("body: Overall note.");
    expect(updated).toContain("c2:");
  });
});

describe("blank-terminated HTML block inside a list ends with its container", () => {
  it("opens a top-level fence from a dedented line after a list HTML block", () => {
    const markdown = [
      "- Item",
      "",
      "  <div>",
      "~~~text",
      "",
      "---",
      "comments:",
      "  c1:",
      "    body: Inside fence.",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");
    const validation = validateRoughdraftMarkdown(markdown);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 0 });
    expect(extractRoughdraftReviewIndex(markdown).items).toEqual([]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Second note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });
    expect(updated).toContain("body: Inside fence.");
    expect(updated.match(/^comments:$/gm)).toHaveLength(2);
    expect(extractRoughdraftReviewIndex(updated).items).toHaveLength(1);
  });
});

describe("HTML comment indentation relative to the list container", () => {
  it("indexes and replies to a review after a comment at a nested item's content column", () => {
    const markdown = [
      "- outer",
      "  - inner",
      "    <!--",
      "    ~~~text",
      "    -->",
      "    Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");
    const validation = validateRoughdraftMarkdown(markdown);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 1 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Done.",
    });
    expect(updated).toContain("    ~~~text");
    expect(
      extractRoughdraftReviewIndex(updated)
        .items.map((item) => item.id)
        .sort(),
    ).toEqual(["c1", "c2"]);
  });
});

describe("fence-shaped line after excess list-marker padding", () => {
  it("keeps excess padding so the tildes stay indented-code content", () => {
    const markdown = ["-     ~~~text", "      code line", ""].join("\n");
    const validation = validateRoughdraftMarkdown(markdown);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 0 });
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Overall note.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });
    expect(updated).toContain("-     ~~~text\n      code line");
    expect(updated).not.toMatch(/^ {6}~~~$/m);
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(
      extractRoughdraftReviewIndex(updated).items.map((item) => item.id),
    ).toEqual(["c1"]);
  });
});

describe("HTML comment interior lines are not Markdown", () => {
  it("skips a fenced CriticMarkup example inside an HTML comment", () => {
    const markdown = [
      "<!--",
      "~~~text",
      "{==hidden==}{>>Hidden example<<}{#c1}",
      "~~~",
      "-->",
      "",
      "Visible {==item==}{>>Visible review<<}{#c1}.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");
    const validation = validateRoughdraftMarkdown(markdown);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 1 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Done.",
    });
    expect(updated).toContain("{==hidden==}{>>Hidden example<<}{#c1}");
    expect(updated.indexOf("Visible")).toBeLessThan(updated.indexOf("c2"));
    expect(
      extractRoughdraftReviewIndex(updated)
        .items.map((item) => item.id)
        .sort(),
    ).toEqual(["c1", "c2"]);
  });
});

describe("consumed HTML lines clear paragraph context", () => {
  it("recognizes a standalone span after an HTML comment closing line", () => {
    const markdown = [
      "<!--",
      "note -->",
      "<span>",
      "~~~text",
      "",
      "Visible {==item==}{>>Visible review<<}{#c1}.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");
    const validation = validateRoughdraftMarkdown(markdown);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 1 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Done.",
    });
    expect(updated).toContain("<span>\n~~~text");
    expect(
      extractRoughdraftReviewIndex(updated)
        .items.map((item) => item.id)
        .sort(),
    ).toEqual(["c1", "c2"]);
  });
});

describe("list prefixes before HTML openers", () => {
  it("recognizes a pre block inside a stacked list item", () => {
    const markdown = [
      "- - <pre>",
      "    ~~~text",
      "    </pre>",
      "    Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");
    const validation = validateRoughdraftMarkdown(markdown);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 1 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Done.",
    });
    expect(updated).toContain("    ~~~text\n    </pre>");
    expect(
      extractRoughdraftReviewIndex(updated)
        .items.map((item) => item.id)
        .sort(),
    ).toEqual(["c1", "c2"]);
  });

  it("recognizes an HTML comment inside a stacked list item", () => {
    const markdown = [
      "- - <!--",
      "    ~~~text",
      "    -->",
      "    Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");
    const validation = validateRoughdraftMarkdown(markdown);
    expect(validation.ok).toBe(true);
    expect(validation.summary).toMatchObject({ comments: 1 });
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Done.",
    });
    expect(updated).toContain("- - <!--\n    ~~~text\n    -->");
    expect(
      extractRoughdraftReviewIndex(updated)
        .items.map((item) => item.id)
        .sort(),
    ).toEqual(["c1", "c2"]);
  });
});

describe("nested list HTML comments and CommonMark HTML block types", () => {
  const endmatter = [
    "",
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ];

  it("recognizes an HTML comment inside a third-level list item", () => {
    const markdown = [
      "- Item",
      "  - Nested",
      "    - <!--",
      "      ~~~text",
      "      -->",
      "      Please revisit {==this==}{>>Needs source<<}{#c1}.",
      ...endmatter,
    ].join("\n");
    const validation = validateRoughdraftMarkdown(markdown);
    expect(validation.ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Done.",
    });
    expect(updated).toContain("      ~~~text\n      -->");
    expect(
      extractRoughdraftReviewIndex(updated)
        .items.map((item) => item.id)
        .sort(),
    ).toEqual(["c1", "c2"]);
  });

  it("keeps a self-closing pre tag out of the raw-HTML state", () => {
    const markdown = [
      "<pre/>",
      "",
      "Please revisit {==this==}{>>Needs source<<}{#c1}.",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Done.",
    });
    expect(
      extractRoughdraftReviewIndex(updated)
        .items.map((item) => item.id)
        .sort(),
    ).toEqual(["c1", "c2"]);
  });

  for (const [name, open, close] of [
    ["processing instruction", "<?php", "?>"],
    ["CDATA", "<![CDATA[", "]]>"],
  ] as const) {
    it(`recognizes an HTML ${name} block before fence matching`, () => {
      const markdown = [
        open,
        "~~~text",
        close,
        "",
        "Please revisit {==this==}{>>Needs source<<}{#c1}.",
        ...endmatter,
      ].join("\n");
      expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
      expect(
        extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
      ).toEqual(["c1"]);
      const updated = appendRoughdraftReply(markdown, {
        parentId: "c1",
        id: "c2",
        author: "user",
        at: "2026-04-28T12:06:00.000Z",
        message: "Done.",
      });
      expect(updated).toContain(`~~~text\n${close}`);
    });
  }
});

describe("endmatter scans around CriticMarkup and single-line HTML blocks", () => {
  const endmatter = [
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ];

  it("skips complete review spans when scanning endmatter delimiters", () => {
    const markdown = [
      "Please revisit {>>",
      "~~~text",
      "~~~<<}{#c1}",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Done.",
    });
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(updated).items.map((item) => item.id),
    ).toEqual(expect.arrayContaining(["c1", "c2"]));
  });

  for (const [name, open] of [
    ["processing instruction", "<?php ?>"],
    ["CDATA", "<![CDATA[]]>"],
  ] as const) {
    it(`clears paragraph state after a single-line ${name} block`, () => {
      const markdown = [
        open,
        "<span>",
        "~~~text",
        "</span>",
        "",
        "Please revisit {==this==}{>>Needs source<<}{#c1}.",
        ...endmatter,
      ].join("\n");
      expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
      expect(
        extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
      ).toEqual(["c1"]);
      const updated = appendRoughdraftReply(markdown, {
        parentId: "c1",
        id: "c2",
        author: "user",
        at: "2026-04-28T12:06:00.000Z",
        message: "Done.",
      });
      expect(
        extractRoughdraftReviewIndex(updated).items.map((item) => item.id),
      ).toEqual(expect.arrayContaining(["c1", "c2"]));
    });
  }

  it("honors paragraph interruption before stripping HTML list prefixes", () => {
    const markdown = [
      "Paragraph",
      "2. <div>",
      "   {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Done.",
    });
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(updated).items.map((item) => item.id),
    ).toEqual(expect.arrayContaining(["c1", "c2"]));
  });
});

describe("repair 129 deferred CriticMarkup and paragraph context", () => {
  const endmatter = [
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ];

  it("skips a closed fenced example with an unmatched review marker", () => {
    const markdown = [
      "```text",
      "{>>",
      "```",
      "",
      "Real {>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Please revise.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });
    expect(updated.match(/^comments:/gm)?.length ?? 0).toBe(1);
    expect(updated).toContain("```text\n{>>\n```");
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
  });

  it("keeps a whole-line span as a paragraph before an ordered fence marker", () => {
    const markdown = [
      "{==Paragraph==}",
      "2. ~~~text",
      "   {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Please revise.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });
    expect(updated).not.toContain("   ~~~");
    expect(updated.match(/^comments:/gm)?.length ?? 0).toBe(1);
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
  });
});

describe("repair 130 CriticMarkup mask indentation, HTML contexts and paragraph state", () => {
  const endmatter = [
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ];

  it("preserves the original content column for fully masked list lines", () => {
    const markdown = [
      "- Item {>>a",
      "",
      "  b",
      "  c<<}{#c1}",
      "  ~~~text",
      "  example",
      "After.",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Please revise.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });
    expect(updated.match(/^comments:/gm)?.length ?? 0).toBe(1);
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
  });

  it("skips CriticMarkup delimiters inside raw HTML blocks", () => {
    const markdown = [
      "<pre>",
      "{>>",
      "</pre>",
      "",
      "Real {>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Please revise.",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
    });
    expect(updated.match(/^comments:/gm)?.length ?? 0).toBe(1);
    expect(updated).toContain("<pre>\n{>>\n</pre>");
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
  });

  it("clears paragraph state when consuming fenced-code lines", () => {
    const markdown = [
      "- ~~~text",
      "  example",
      "After.",
      "",
      "  ~~~",
      "Unindented content",
      "  ~~~",
      "",
      "  {>>review<<}{#c1}",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
      message: "Done.",
    });
    expect(updated.match(/^comments:/gm)?.length ?? 0).toBe(1);
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
  });
});

describe("repair 130 masker contexts follow-up", () => {
  const endmatter = [
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ];

  it("tracks list-container fences while masking CriticMarkup", () => {
    const markdown = [
      "- ~~~text",
      "  example",
      "  ~~~",
      "",
      "{>>Root",
      "~~~<<}{#c1}",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
      message: "Done.",
    });
    expect(updated).toContain("c2:");
    expect(updated.match(/^comments:/gm)?.length ?? 0).toBe(1);
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
  });

  it("does not treat frontmatter block scalars as masking fences", () => {
    const markdown = [
      "---",
      "title: Notes",
      "example: |",
      "  ~~~text",
      "---",
      "",
      "{>>Root",
      "~~~<<}{#c1}",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
      message: "Done.",
    });
    expect(updated).toContain("c2:");
    expect(updated.match(/^comments:/gm)?.length ?? 0).toBe(1);
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
  });

  it("preserves tab indentation inside a masked multiline comment", () => {
    const markdown = [
      "- Item {>>a",
      "",
      "\tb",
      "  c<<}{#c1}",
      "  ~~~text",
      "  example",
      "After.",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:05:00.000Z",
      message: "Done.",
    });
    expect(updated).toContain("c2:");
    expect(updated).toContain("by: user");
    expect(updated.match(/^comments:/gm)?.length ?? 0).toBe(1);
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
  });
});

describe("deferred Codex P2 masker and paragraph context fixes", () => {
  const endmatter = [
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ];

  it("ends paragraph context after a setext equals underline", () => {
    const markdown = [
      "Heading",
      "===",
      "2. ~~~text",
      "   example",
      "   ~~~",
      "",
      "Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Done.",
    });
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(updated).items.map((item) => item.id),
    ).toEqual(expect.arrayContaining(["c1", "c2"]));
  });

  it("measures a thematic break relative to the active list container", () => {
    const markdown = [
      "- Parent",
      "  - Child",
      "    * * *",
      "      ~~~text",
      "    at the item content column",
      "      ~~~",
      "",
      "Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Done.",
    });
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(updated).items.map((item) => item.id),
    ).toEqual(expect.arrayContaining(["c1", "c2"]));
  });

  it("applies ordered interruption checks to HTML-comment prefixes", () => {
    const markdown = [
      "Paragraph",
      "2. <!--",
      "   {==this==}{>>Needs source<<}{#c1}.",
      "   -->",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Done.",
    });
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(updated).items.map((item) => item.id),
    ).toEqual(expect.arrayContaining(["c1", "c2"]));
  });

  it("honors HTML container exits in the masking prepass", () => {
    const markdown = [
      "- <div>",
      "  </div>",
      "{>>Root review",
      "~~~<<}{#c1}",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Another overall note.",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
    });
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
  });

  it("clears paragraph state for consumed HTML lines in the masker", () => {
    const markdown = [
      "<?php ?>",
      "<span>",
      "~~~text",
      "</span>",
      "",
      "{>>Root review",
      "~~~<<}{#c1}",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Another overall note.",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
    });
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
  });
});

describe("Codex P2 follow-up regressions", () => {
  const endmatter = [
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ];

  const assertIndexedAndReplyable = (markdown: string) => {
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Done.",
    });
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(updated).items.map((item) => item.id),
    ).toEqual(expect.arrayContaining(["c1", "c2"]));
  };

  it("keeps valid frontmatter closed before nested review-like body text", () => {
    const markdown = [
      "---",
      "title: Notes",
      "---",
      "comments:",
      "  Introductory prose",
      "",
      "Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      "---",
      "",
      "Body after break.",
      "",
      ...endmatter,
    ].join("\n");
    assertIndexedAndReplyable(markdown);
  });

  it("clears paragraph state after a leading indented code line", () => {
    const markdown = [
      "    sample",
      "2. ~~~text",
      "   example",
      "   ~~~",
      "",
      "Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    assertIndexedAndReplyable(markdown);
  });

  it("honors non-interrupting ordered markers when classifying paragraph lines", () => {
    const markdown = [
      "Paragraph",
      "2. # Heading",
      "2. ~~~text",
      "   Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    assertIndexedAndReplyable(markdown);
  });

  it("measures setext indentation within the active list container", () => {
    const markdown = [
      "- Parent",
      "  - Heading",
      "    ===",
      "    2. ~~~text",
      "       example",
      "       ~~~",
      "",
      "    Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    assertIndexedAndReplyable(markdown);
  });
});

describe("notifications 54 link definitions and partially masked leading spans", () => {
  const endmatter = [
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ];

  it("excludes a link reference definition from paragraph state", () => {
    const markdown = [
      "[ref]: /url",
      "2. ~~~text",
      "   example",
      "   ~~~",
      "",
      "Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Another overall note.",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
    });
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(updated).toContain("[ref]: /url\n2. ~~~text\n   example\n   ~~~");
  });

  it("preserves paragraph context for a partially masked leading span", () => {
    const markdown = [
      "{==Intro==} text",
      "2. ~~~text",
      "   continuation",
      "",
      "Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Another overall note.",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
    });
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(updated).not.toContain("   ~~~");
    expect(updated).toContain("{==Intro==} text\n2. ~~~text\n   continuation");
  });
});

describe("repair 133 table, list-prefix masker and bare-label regressions", () => {
  const endmatter = [
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ];

  it("treats a table row as non-paragraph before an ordered list fence", () => {
    const markdown = [
      "| Name | Value |",
      "| --- | --- |",
      "| a | b |",
      "2. ~~~text",
      "   example",
      "   ~~~",
      "",
      "Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Another overall note.",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
    });
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(updated).toContain("| a | b |\n2. ~~~text\n   example\n   ~~~");
  });

  it("preserves masked item content after a list marker", () => {
    const markdown = [
      "- {==Item==}",
      "  2. ~~~text",
      "     continuation",
      "",
      "Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Another overall note.",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
    });
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(updated).toContain("- {==Item==}\n  2. ~~~text\n     continuation");
    expect(updated).not.toContain("     ~~~");
  });

  it("requires a destination before treating a bare label as a link definition", () => {
    const markdown = [
      "[ref]:",
      "2. ~~~text",
      '   {>>Needs a source.<<}{id="c1" by="user" at="2026-04-28T12:00:00.000Z"}',
      "",
      "---",
      "comments:",
      "  c2:",
      "    body: Overall note.",
      "    by: user",
      '    at: "2026-04-28T12:05:00.000Z"',
      "---",
      "",
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1", "c2"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c3",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Added a source.",
    });
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
    expect(updated).toContain(
      '[ref]:\n2. ~~~text\n   {>>Needs a source.<<}{id="c1" by="user" at="2026-04-28T12:00:00.000Z"}',
    );
    expect(updated).not.toContain("   ~~~");
  });

  it("keeps multiline reference definition destinations out of paragraph state", () => {
    const markdown = [
      "[ref]:",
      "  /url",
      "2. ~~~text",
      "   example",
      "   ~~~",
      "",
      "Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Another overall note.",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
    });
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(updated).toContain("[ref]:\n  /url\n2. ~~~text\n   example\n   ~~~");
  });

  it("keeps next-line reference definition titles out of paragraph state", () => {
    const markdown = [
      "[ref]:",
      "  /url",
      '  "Title"',
      "2. ~~~text",
      "   example",
      "   ~~~",
      "",
      "Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Added a source.",
    });
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
    expect(updated).toContain(
      '[ref]:\n  /url\n  "Title"\n2. ~~~text\n   example\n   ~~~',
    );
    expect(updated).not.toContain("   ~~~\n\n---\ncomments:");
  });

  it("ignores escaped pipes when counting table header columns", () => {
    const markdown = [
      "| A \\| B | C |",
      "| --- | --- |",
      "| a | b |",
      "2. ~~~text",
      "   example",
      "   ~~~",
      "",
      "Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Another overall note.",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
    });
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(updated).toContain(
      "| A \\| B | C |\n| --- | --- |\n| a | b |\n2. ~~~text\n   example\n   ~~~",
    );
  });
});

describe("repair 134 escaped backticks and list-container reference continuations", () => {
  const endmatter = [
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ];

  it("ignores an escaped backtick while masking a root comment", () => {
    const markdown = [
      "Earlier paragraph mentions \\`escaped tick.",
      "",
      "{>>Root comment with `code` and snippet:",
      "~~~<<}{#c1}",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftDocumentComment(markdown, {
      message: "Another overall note.",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
    });
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
    expect(updated).toContain("Root comment with `code` and snippet:");
  });

  it("measures reference definition continuations within a list item", () => {
    const markdown = [
      "- Parent",
      "",
      "  [ref]:",
      "    /url",
      '    "Title"',
      "  2. ~~~text",
      "     example",
      "     ~~~",
      "",
      "  Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Added a source.",
    });
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
    expect(updated).toContain("     example\n     ~~~");
    expect(updated).toContain("Added a source.");
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
  });
});

describe("notifications 56 block-scoped inline code and multiline reference titles", () => {
  const endmatter = [
    "---",
    "comments:",
    "  c1:",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ];

  it("does not pair inline code backticks across Markdown blocks", () => {
    const markdown = [
      "Paragraph with an unmatched ` tick.",
      "",
      "{>>Root comment with `code` and snippet:",
      "~~~<<}{#c1}",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Added a source.",
    });
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
    expect(updated).toContain("Root comment with `code` and snippet:");
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
  });

  it("tracks a reference title across physical lines", () => {
    const markdown = [
      "[ref]: /url",
      '  "long',
      '  title"',
      "2. ~~~text",
      "   example",
      "   ~~~",
      "",
      "Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    expect(validateRoughdraftMarkdown(markdown).ok).toBe(true);
    expect(
      extractRoughdraftReviewIndex(markdown).items.map((item) => item.id),
    ).toEqual(["c1"]);
    const updated = appendRoughdraftReply(markdown, {
      parentId: "c1",
      id: "c2",
      author: "user",
      at: "2026-04-28T12:06:00.000Z",
      message: "Added a source.",
    });
    expect(validateRoughdraftMarkdown(updated).ok).toBe(true);
    expect(updated).toContain('  "long\n  title"');
    expect(updated).toContain("   example\n   ~~~");
    expect(updated.match(/^comments:$/gm)).toHaveLength(1);
  });
});
