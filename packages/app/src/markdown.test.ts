import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  rawMarkdownBlockAttribute,
  splitYamlDocumentMetadata,
  splitYamlFrontmatter,
  toHtml,
  toMarkdown,
} from "./markdown";

function readMarkdownFixture(name: string): string {
  return fs.readFileSync(
    path.join(process.cwd(), "test", "fixtures", "markdown", name),
    "utf8",
  );
}

describe("splitYamlFrontmatter", () => {
  it("preserves CRLF frontmatter byte-for-byte while splitting the body", () => {
    const input = "---\r\ntitle: CRLF\r\n---\r\n\r\n# Body\r\n";

    expect(splitYamlFrontmatter(input)).toEqual({
      frontmatter: "---\r\ntitle: CRLF\r\n---\r\n\r\n",
      body: "# Body\r\n",
    });
  });

  it("preserves empty frontmatter and table-like YAML text", () => {
    const empty = "---\n---\n\n# Body\n";
    const tableLike = readMarkdownFixture("frontmatter-table-yaml.md");

    expect(splitYamlFrontmatter(empty)).toEqual({
      frontmatter: "---\n---\n\n",
      body: "# Body\n",
    });
    expect(splitYamlFrontmatter(tableLike).frontmatter).toContain(
      "  | column | value |",
    );
  });
});

describe("toHtml", () => {
  it("preserves original markdown paths while resolving rendered URLs", () => {
    const html = toHtml(
      "[Draft](notes/draft.md)\n\n![Sketch](images/sketch.png)\n\n[Docs](https://example.com)",
      {
        resolveFileUrl: (path) => `/api/files?path=${encodeURIComponent(path)}`,
      },
    );

    expect(html).toContain(
      '<a href="/api/files?path=notes%2Fdraft.md" data-markdown-src="notes/draft.md">Draft</a>',
    );
    expect(html).toContain(
      '<img src="/api/files?path=images%2Fsketch.png" alt="Sketch" data-markdown-src="images/sketch.png">',
    );
    expect(html).toContain(
      '<a href="https://example.com" data-markdown-src="https://example.com" target="_blank" rel="noreferrer noopener">Docs</a>',
    );
  });

  it("can resolve markdown document links separately from file assets", () => {
    const html = toHtml(
      "[Target](local-link-target.md)\n\n![Diagram](local-link-target.md)",
      {
        resolveFileUrl: (path) => `/api/files?path=${encodeURIComponent(path)}`,
        resolveLinkUrl: (path) =>
          path.endsWith(".md")
            ? `/?path=${encodeURIComponent(`/project/${path}`)}`
            : null,
      },
    );

    expect(html).toContain(
      '<a href="/?path=%2Fproject%2Flocal-link-target.md" data-markdown-src="local-link-target.md">Target</a>',
    );
    expect(html).toContain(
      '<img src="/api/files?path=local-link-target.md" alt="Diagram" data-markdown-src="local-link-target.md">',
    );
  });

  it("renders in-page anchors, mailto links, task lists, and table fixtures", () => {
    const html = toHtml(
      `${readMarkdownFixture("links-and-images.md")}\n${readMarkdownFixture("tables-and-task-lists.md")}`,
    );

    expect(html).toContain(
      '<a href="#links-and-images" data-markdown-src="#links-and-images">In-page anchor</a>',
    );
    expect(html).toContain(
      '<a href="mailto:review@example.com" data-markdown-src="mailto:review@example.com">Mail</a>',
    );
    expect(html).toContain('<ul data-type="taskList">');
    expect(html).toContain("<table>");
    expect(html).toContain(
      '<img src="./images/sketch.png" alt="Sketch" title="Sketch title" data-markdown-src="./images/sketch.png">',
    );
  });

  it("round-trips headerless HTML tables to valid GFM table markdown", () => {
    expect(toMarkdown(toHtml(readMarkdownFixture("headerless-table.md")))).toBe(
      [
        "# Headerless Table",
        "|     |     |",
        "| --- | --- |",
        "| First | Ready |",
        "| Second | Open |",
        "",
      ].join("\n"),
    );
  });
});

describe("normalizeBlockSpacing", () => {
  it("does not add blank lines between headings and adjacent blocks on round-trip", () => {
    const compact = [
      "# OpenAI Chat API Compatibility Plan",
      "## Goal",
      "Build a Python/Flask service that exposes endpoints.",
      "## Source References",
      "- Codex app-server documentation",
      "- OpenAI Chat Completions overview",
      "## Key Capabilities",
      "1. First capability",
      "2. Second capability",
      "",
    ].join("\n");

    expect(toMarkdown(toHtml(compact))).toBe(compact);
  });

  it("preserves paragraph separation", () => {
    const spaced = "First paragraph.\n\nSecond paragraph.\n";

    expect(toMarkdown(toHtml(spaced))).toBe(spaced);
  });

  it("uses dash bullet markers and compact list indentation", () => {
    const html = "<ul><li>Alpha</li><li>Beta</li></ul>";

    expect(toMarkdown(html)).toBe("- Alpha\n- Beta\n");
  });
});

describe("toMarkdown", () => {
  it("round-trips local links and images to normalized markdown paths", () => {
    const markdown = toMarkdown(
      '<p><a href="/api/files?path=notes%2Fdraft.md" data-markdown-src="../notes/draft.md">Draft</a></p><p><img src="/api/files?path=images%2Fsketch.png" alt="Sketch" data-markdown-src="images/sketch.png"></p>',
    );

    expect(markdown).toContain("[Draft](../notes/draft.md)");
    expect(markdown).toContain("![Sketch](./images/sketch.png)");
  });

  it("keeps in-page anchors untouched", () => {
    const markdown = toMarkdown(
      '<p><a href="#comments">Jump to comments</a></p>',
    );

    expect(markdown).toBe("[Jump to comments](#comments)\n");
  });

  it("ends output with exactly one newline", () => {
    expect(toMarkdown("<p>Done</p>\n\n")).toBe("Done\n");
  });

  it("documents the raw HTML policy for generic inline HTML and protected blocks", () => {
    expect(toMarkdown('<p><span data-x="1">raw</span></p>')).toBe("raw\n");

    const protectedMarkdown = "<!-- keep this source note -->\n";
    const encoded = encodeURIComponent(protectedMarkdown);

    expect(
      toMarkdown(`<div ${rawMarkdownBlockAttribute}="${encoded}"></div>`),
    ).toBe(protectedMarkdown);
  });
});

describe("splitYamlDocumentMetadata", () => {
  it("reads YAML endmatter closed with a trailing --- and drops the closing delimiter", () => {
    const input = [
      "Intro {==target==}{>>Why?<<}{#c1}.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-12-27T10:00:00.000Z"',
      "  c2:",
      "    body: Because.",
      "    by: AI",
      '    at: "2026-12-27T11:00:00.000Z"',
      "    re: c1",
      "---",
      "",
    ].join("\n");

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(body).toBe("Intro {==target==}{>>Why?<<}{#c1}.\n");
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("re: c1");
    expect(endmatter).not.toContain("---\n---");
    expect(endmatter!.trimEnd().endsWith("---")).toBe(false);
  });

  it("does not treat a body ending in a horizontal rule as endmatter", () => {
    const input = "Intro\n\n---\n\nMore text\n\n---\n";
    expect(splitYamlDocumentMetadata(input)).toEqual({
      frontmatter: null,
      body: input,
      endmatter: null,
    });
  });
});

describe("splitYamlDocumentMetadata closing delimiter whitespace", () => {
  it("preserves trailing spaces and blank lines in a block scalar", () => {
    const input = [
      "Intro {==target==}{>>Why?<<}{#c1}.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    body: |+",
      "      Reply  ",
      "",
      "",
      "---",
      "",
    ].join("\n");

    const { endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("      Reply  \n\n\n");
    expect(endmatter).not.toContain("---\n---");
  });

  it("ignores delimiters inside an EOF-terminated fenced YAML example", () => {
    const input = [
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

    expect(splitYamlDocumentMetadata(input)).toEqual({
      frontmatter: null,
      body: input,
      endmatter: null,
    });
  });
});

describe("splitYamlDocumentMetadata list-container fences", () => {
  it("keeps endmatter after a closed fenced block inside a list item", () => {
    const input = [
      "Intro {==target==}{>>Why?<<}{#c1}.",
      "",
      "- ~~~text",
      "  example line",
      "  ~~~",
      "",
      "---",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-12-27T10:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("- ~~~text");
    expect(body).toContain("  ~~~");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata implicit and non-fence containers", () => {
  it("keeps endmatter after a list-container fence ends implicitly", () => {
    const input = [
      "Intro {==target==}{>>Why?<<}{#c1}.",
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
      '    at: "2026-12-27T10:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("Unindented paragraph.");
    expect(body).not.toContain("comments:");
  });

  it("treats a tab-indented fence example as an indented code block", () => {
    const input = [
      "Intro {==target==}{>>Why?<<}{#c1}.",
      "",
      "\t~~~text",
      "\texample line",
      "\t~~~",
      "",
      "---",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-12-27T10:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("\t~~~text");
    expect(body).not.toContain("comments:");
  });

  it("ignores literal fence lines inside HTML comments", () => {
    const input = [
      "Intro {==target==}{>>Why?<<}{#c1}.",
      "",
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
      '    at: "2026-12-27T10:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("<!--");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata column-zero closing fences", () => {
  it("keeps endmatter after a closed column-zero fenced block", () => {
    const input = [
      "Intro {==target==}{>>Why?<<}{#c1}.",
      "",
      "```text",
      "example line",
      "```",
      "",
      "---",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-12-27T10:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("```text");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata list-container fences and column-zero openers", () => {
  it("keeps a YAML example in the body after a column-zero fence inside a list", () => {
    const input = [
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
      '    at: "2026-12-27T10:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toBeNull();
    expect(body).toContain("- ~~~text");
    expect(body).toContain("  c9:");
  });

  it("keeps endmatter after a continuation-line fence inside a list ends", () => {
    const input = [
      "Intro {==target==}{>>Why?<<}{#c1}.",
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
      '    at: "2026-12-27T10:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("Unindented paragraph.");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata code examples and raw HTML blocks", () => {
  it("does not enter HTML-comment state from a four-space indented example", () => {
    const input = [
      "Intro {==target==}{>>Why?<<}{#c1}.",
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
      '    at: "2026-12-27T10:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("    <!--");
    expect(body).not.toContain("comments:");
  });

  it("ends an HTML comment when its list container ends", () => {
    const input = [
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
      '    at: "2026-12-27T10:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("Unindented paragraph.");
    expect(body).not.toContain("comments:");
  });

  it("ignores literal fence lines inside a pre block", () => {
    const input = [
      "Intro {==target==}{>>Why?<<}{#c1}.",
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
      '    at: "2026-12-27T10:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("<pre>");
    expect(body).toContain("~~~text");
    expect(body).not.toContain("comments:");
  });

  it("ignores literal fence lines inside a details block", () => {
    const input = [
      "Intro {==target==}{>>Why?<<}{#c1}.",
      "",
      "<details>",
      "~~~text",
      "</details>",
      "",
      "---",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-12-27T10:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("<details>");
    expect(body).toContain("~~~text");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata after a thematic break", () => {
  it("keeps endmatter after a thematic break and an indented fence", () => {
    const input = [
      "Intro {==target==}{>>Why?<<}{#c1}.",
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
      '    at: "2026-12-27T10:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("- - -");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata comment and lazy list continuations", () => {
  it("skips the HTML-comment closing line before matching fences", () => {
    const input = [
      "Intro {==target==}{>>Why?<<}{#c1}.",
      "",
      "<!--",
      "~~~ -->",
      "",
      "---",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-12-27T10:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("~~~ -->");
    expect(body).not.toContain("comments:");
  });

  it("ends raw HTML state when its list container ends", () => {
    const input = [
      "- Item",
      "  <pre>",
      "  example inside pre",
      "",
      "Unindented paragraph.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    body: Overall note.",
      "    by: user",
      '    at: "2026-12-27T10:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("Unindented paragraph.");
    expect(body).not.toContain("comments:");
  });

  it("preserves list context across lazy paragraph continuations", () => {
    const input = [
      "Intro {==target==}{>>Why?<<}{#c1}.",
      "",
      "- Item",
      "continued",
      "  ~~~text",
      "  example line",
      "",
      "Unindented paragraph.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-12-27T10:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("Unindented paragraph.");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata marker-only list items", () => {
  it("keeps endmatter after a fence in a marker-only list item", () => {
    const input = [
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
      '    at: "2026-12-27T10:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("Unindented paragraph.");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata closing block tags and list paragraphs", () => {
  it("treats a closing block tag as a blank-terminated HTML block", () => {
    const input = [
      "Intro {==target==}{>>Why?<<}{#c1}.",
      "",
      "</div>",
      "~~~text",
      "",
      "---",
      "comments:",
      "  c1:",
      "    body: Overall note.",
      "    by: user",
      '    at: "2026-12-27T10:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("~~~text");
    expect(body).not.toContain("comments:");
  });

  it("ends the list after a heading item when an unindented paragraph follows", () => {
    const input = [
      "- # Heading",
      "Unindented paragraph.",
      "  ~~~text",
      "unindented content",
      "  ~~~",
      "  Intro {==target==}{>>Why?<<}{#c1}.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    body: Overall note.",
      "    by: user",
      '    at: "2026-12-27T10:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("  Intro {==target==}");
    expect(body).not.toContain("comments:");
  });

  it("tracks every container in a stacked list prefix", () => {
    const input = [
      "- - Child",
      "    ~~~text",
      "    fence content",
      "  Intro {==target==}{>>Why?<<}{#c1}.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    body: Overall note.",
      "    by: user",
      '    at: "2026-12-27T10:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("  Intro {==target==}");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata unmatched leading rule", () => {
  it("keeps endmatter outside an unmatched leading frontmatter opener", () => {
    const input = [
      "---",
      "# Doc",
      "",
      "Body.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    body: Overall note.",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "",
    ].join("\n");

    const { frontmatter, body, endmatter } = splitYamlDocumentMetadata(input);
    expect(frontmatter).toBeNull();
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("Body.");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata HTML container exits before closing tokens", () => {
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

  it("scans a dedented comment closing line as a top-level fence opener", () => {
    const input = ["- Item", "  <!--", "~~~ -->", ...endmatterExample].join(
      "\n",
    );
    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toBeNull();
    expect(body).toContain("~~~ -->");
    expect(body).toContain("comments:");
  });

  it("scans a dedented raw HTML closing line as a top-level fence opener", () => {
    const input = ["- Item", "  <pre>", "~~~ </pre>", ...endmatterExample].join(
      "\n",
    );
    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toBeNull();
    expect(body).toContain("~~~ </pre>");
    expect(body).toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata ordered list paragraph interruption", () => {
  it("does not treat an ordered list starting at 2 as a fence container", () => {
    const input = [
      "Intro paragraph.",
      "2. ~~~text",
      "   Intro {==target==}{>>Why?<<}{#c1}.",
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

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("2. ~~~text");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata comments-prefixed body text", () => {
  it("keeps a real frontmatter closer before comments-prefixed body text", () => {
    const input = [
      "---",
      "title: Notes",
      "---",
      "comments: intro.",
      "",
      "Body paragraph.",
      "",
      "---",
      "",
      "More body.",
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
    const { frontmatter, body, endmatter } = splitYamlDocumentMetadata(input);
    expect(frontmatter).toBe("---\ntitle: Notes\n---\n");
    expect(body).toContain("comments: intro.");
    expect(body).toContain("Body paragraph.");
    expect(endmatter).toContain("c1:");
  });
});

describe("splitYamlDocumentMetadata setext underline before a two-space fence", () => {
  it("does not treat a setext underline as an empty list item", () => {
    const input = [
      "Heading",
      "-",
      "",
      "  ~~~text",
      "unindented content",
      "  ~~~",
      "",
      "After fence.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    body: Overall note.",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
    ].join("\n");
    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("c1:");
    expect(body).toContain("Heading");
    expect(body).toContain("  ~~~text");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata excessive padding after a list marker", () => {
  it("normalizes the marker padding so the container fence ends", () => {
    const input = [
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
    ].join("\n");
    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("c1:");
    expect(body).toContain("-     indented code");
    expect(body).toContain("Unindented paragraph.");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata ordered list sibling fences", () => {
  it("recognizes a non-1 sibling item fence in an existing list", () => {
    const input = [
      "- Parent",
      "  1. First",
      "  2. ~~~text",
      "     example",
      "     ~~~",
      "",
      "After fence.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    body: Overall note.",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
    ].join("\n");
    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("c1:");
    expect(body).toContain("2. ~~~text");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata tab-expanded list markers", () => {
  it("keeps endmatter after a tab-indented fence inside a tab-marker list item", () => {
    const input = [
      "-\tItem",
      "\t~~~text",
      "\texample line",
      "\t~~~",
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

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("-\tItem");
    expect(body).toContain("\t~~~text");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata nested-list raw HTML blocks", () => {
  it("recognizes a four-column pre block inside a nested list item", () => {
    const input = [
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

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("    <pre>");
    expect(body).toContain("    ~~~text");
    expect(body).toContain("{#c1}");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata standalone inline-tag HTML blocks", () => {
  it("recognizes a standalone span line before a literal fence line", () => {
    const input = [
      "<span>",
      "~~~text",
      "",
      "Intro {==target==}{>>Why?<<}{#c1}.",
      "",
      "---",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");

    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("<span>");
    expect(body).toContain("~~~text");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata list-container blank HTML blocks", () => {
  it("lets a dedented fence opener after a list HTML block swallow the YAML example", () => {
    const input = [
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
    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toBeNull();
    expect(body).toContain("~~~text");
    expect(body).toContain("Inside fence.");
  });
});

describe("splitYamlDocumentMetadata HTML context state", () => {
  it("clears paragraph state after an HTML comment closing line", () => {
    const input = [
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
    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("c1:");
    expect(body).toContain("<span>\n~~~text");
    expect(body).not.toContain("comments:");
  });

  it("skips CriticMarkup lines inside HTML comments", () => {
    const input = [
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
    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("c1:");
    expect(body).toContain("<!--");
    expect(body).toContain("Hidden example");
  });

  it("recognizes a pre block inside a stacked list item", () => {
    const input = [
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
    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("c1:");
    expect(body).toContain("- - <pre>\n    ~~~text\n    </pre>");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata nested comments and HTML block types", () => {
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
    const input = [
      "- Item",
      "  - Nested",
      "    - <!--",
      "      ~~~text",
      "      -->",
      "      Please revisit {==this==}{>>Needs source<<}{#c1}.",
      ...endmatter,
    ].join("\n");
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain("      ~~~text\n      -->");
    expect(body).not.toContain("comments:");
  });

  it("masks a multiline comment after a third-level list fence", () => {
    const input = [
      "- First",
      "  - Second",
      "    - ~~~text",
      "      example line",
      "      ~~~",
      "      {>>Review note:",
      "~~~<<}{#c2}",
      "",
      "Please revisit {==this==}{>>Needs source<<}{#c1}.",
      ...endmatter,
    ].join("\n");
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).not.toContain("comments:");
  });

  it("keeps a self-closing pre tag out of the raw-HTML state", () => {
    const input = [
      "<pre/>",
      "",
      "Please revisit {==this==}{>>Needs source<<}{#c1}.",
      ...endmatter,
    ].join("\n");
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain("<pre/>");
    expect(body).not.toContain("comments:");
  });

  for (const [name, open, close] of [
    ["processing instruction", "<?php", "?>"],
    ["CDATA", "<![CDATA[", "]]>"],
  ] as const) {
    it(`recognizes an HTML ${name} block before fence matching`, () => {
      const input = [
        open,
        "~~~text",
        close,
        "",
        "Please revisit {==this==}{>>Needs source<<}{#c1}.",
        ...endmatter,
      ].join("\n");
      const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
      expect(parsed).toContain("c1:");
      expect(body).toContain(`~~~text\n${close}`);
      expect(body).not.toContain("comments:");
    });
  }
});

describe("splitYamlDocumentMetadata deferred CriticMarkup and paragraph context", () => {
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
    const input = [
      "```text",
      "{>>",
      "```",
      "",
      "Real {>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain("```text\n{>>\n```");
    expect(body).not.toContain("comments:");
  });

  it("keeps a whole-line span as a paragraph before an ordered fence marker", () => {
    const input = [
      "{==Paragraph==}",
      "2. ~~~text",
      "   {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain("2. ~~~text\n   {==this==}{>>Needs source<<}{#c1}.");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata repair 130 masker contexts", () => {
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
    const input = [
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
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).not.toContain("comments:");
  });

  it("skips CriticMarkup delimiters inside raw HTML blocks", () => {
    const input = [
      "<pre>",
      "{>>",
      "</pre>",
      "",
      "Real {>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain("<pre>\n{>>\n</pre>");
    expect(body).not.toContain("comments:");
  });

  it("clears paragraph state when consuming fenced-code lines", () => {
    const input = [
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
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata notifications pass 52 masker", () => {
  it("rejects indented-code HTML openers before masking CriticMarkup", () => {
    const input = [
      "Intro.",
      "",
      "    <!--",
      "example line",
      "",
      "{>>Root",
      "~~~<<}{#c1}",
      "",
      "---",
      "comments:",
      "  c1:",
      "    by: user",
      '    at: "2026-04-28T12:00:00.000Z"',
      "---",
      "",
    ].join("\n");
    const { body, endmatter } = splitYamlDocumentMetadata(input);
    expect(endmatter).toContain("comments:");
    expect(endmatter).toContain("c1:");
    expect(body).toContain("    <!--");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata repair 130 masker follow-up", () => {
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
    const input = [
      "- ~~~text",
      "  example",
      "  ~~~",
      "",
      "{>>Root",
      "~~~<<}{#c1}",
      "",
      ...endmatter,
    ].join("\n");
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).not.toContain("comments:");
  });

  it("does not treat frontmatter block scalars as masking fences", () => {
    const input = [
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
    const {
      frontmatter,
      body,
      endmatter: parsed,
    } = splitYamlDocumentMetadata(input);
    expect(frontmatter).toContain("example: |");
    expect(parsed).toContain("c1:");
    expect(body).not.toContain("comments:");
  });

  it("preserves tab indentation inside a masked multiline comment", () => {
    const input = [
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
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata deferred Codex P2 fixes", () => {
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
    const input = [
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
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain("2. ~~~text");
    expect(body).not.toContain("comments:");
  });

  it("measures a thematic break relative to the active list container", () => {
    const input = [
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
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain("Please revisit");
    expect(body).not.toContain("comments:");
  });

  it("applies ordered interruption checks to HTML-comment prefixes", () => {
    const input = [
      "Paragraph",
      "2. <!--",
      "   {==this==}{>>Needs source<<}{#c1}.",
      "   -->",
      "",
      ...endmatter,
    ].join("\n");
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain("Needs source");
    expect(body).not.toContain("comments:");
  });

  it("honors HTML container exits in the masking prepass", () => {
    const input = [
      "- <div>",
      "  </div>",
      "{>>Root review",
      "~~~<<}{#c1}",
      "",
      ...endmatter,
    ].join("\n");
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).not.toContain("comments:");
  });

  it("clears paragraph state for consumed HTML lines in the masker", () => {
    const input = [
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
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata Codex P2 follow-up regressions", () => {
  const endmatter = [
    "---",
    "comments:",
    "  c1:",
    "    body: Overall note.",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ];

  it("keeps valid frontmatter closed before nested review-like body text", () => {
    const input = [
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
    const {
      frontmatter,
      body,
      endmatter: parsed,
    } = splitYamlDocumentMetadata(input);
    expect(frontmatter).toBe("---\ntitle: Notes\n---\n");
    expect(body).toContain("Introductory prose");
    expect(body).toContain("Please revisit {==this==}");
    expect(parsed).toContain("c1:");
  });

  it("clears paragraph state after a leading indented code line", () => {
    const input = [
      "    sample",
      "2. ~~~text",
      "   example",
      "   ~~~",
      "",
      "Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain("    sample");
    expect(body).toContain("2. ~~~text");
    expect(body).not.toContain("comments:");
  });

  it("honors non-interrupting ordered markers when classifying paragraph lines", () => {
    const input = [
      "Paragraph",
      "2. # Heading",
      "2. ~~~text",
      "   Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain("2. # Heading");
    expect(body).toContain("2. ~~~text");
    expect(body).not.toContain("comments:");
  });

  it("measures setext indentation within the active list container", () => {
    const input = [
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
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain("    ===");
    expect(body).toContain("    2. ~~~text");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata notifications 54 link definitions and partially masked leading spans", () => {
  const endmatter = [
    "---",
    "comments:",
    "  c1:",
    "    body: Overall note.",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ];

  it("excludes a link reference definition from paragraph state", () => {
    const input = [
      "[ref]: /url",
      "2. ~~~text",
      "   example",
      "   ~~~",
      "",
      "Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain("[ref]: /url");
    expect(body).toContain("2. ~~~text");
    expect(body).toContain("   example");
    expect(body).toContain("   ~~~");
    expect(body).not.toContain("comments:");
  });

  it("preserves paragraph context for a partially masked leading span", () => {
    const input = [
      "{==Intro==} text",
      "2. ~~~text",
      "   continuation",
      "",
      "Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain("{==Intro==} text");
    expect(body).toContain("2. ~~~text");
    expect(body).toContain("   continuation");
    expect(body).not.toContain("   ~~~");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata repair 133 table, list-prefix masker and bare-label regressions", () => {
  const endmatter = [
    "---",
    "comments:",
    "  c1:",
    "    body: Overall note.",
    "    by: user",
    '    at: "2026-04-28T12:00:00.000Z"',
    "---",
    "",
  ];

  it("treats a table row as non-paragraph before an ordered list fence", () => {
    const input = [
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
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain("| a | b |\n2. ~~~text\n   example\n   ~~~");
    expect(body).not.toContain("comments:");
  });

  it("preserves masked item content after a list marker", () => {
    const input = [
      "- {==Item==}",
      "  2. ~~~text",
      "     continuation",
      "",
      "Please revisit {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain("- {==Item==}\n  2. ~~~text\n     continuation");
    expect(body).not.toContain("     ~~~");
    expect(body).not.toContain("comments:");
  });

  it("requires a destination before treating a bare label as a link definition", () => {
    const input = [
      "[ref]:",
      "2. ~~~text",
      "   {==this==}{>>Needs source<<}{#c1}.",
      "",
      ...endmatter,
    ].join("\n");
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain(
      "[ref]:\n2. ~~~text\n   {==this==}{>>Needs source<<}{#c1}.",
    );
    expect(body).not.toContain("   ~~~");
    expect(body).not.toContain("comments:");
  });

  it("keeps multiline reference definition destinations out of paragraph state", () => {
    const input = [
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
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain("[ref]:\n  /url\n2. ~~~text\n   example\n   ~~~");
    expect(body).not.toContain("comments:");
  });

  it("keeps next-line reference definition titles out of paragraph state", () => {
    const input = [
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
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain(
      '[ref]:\n  /url\n  "Title"\n2. ~~~text\n   example\n   ~~~',
    );
    expect(body).not.toContain("comments:");
  });

  it("ignores escaped pipes when counting table header columns", () => {
    const input = [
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
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain(
      "| A \\| B | C |\n| --- | --- |\n| a | b |\n2. ~~~text\n   example\n   ~~~",
    );
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata repair 134 escaped backticks and list-container reference continuations", () => {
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
    const input = [
      "Earlier paragraph mentions \\`escaped tick.",
      "",
      "{>>Root comment with `code` and snippet:",
      "~~~<<}{#c1}",
      "",
      ...endmatter,
    ].join("\n");
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain("Earlier paragraph mentions \\`escaped tick.");
    expect(body).not.toContain("comments:");
  });

  it("measures reference definition continuations within a list item", () => {
    const input = [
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
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain("  [ref]:");
    expect(body).toContain("     example\n     ~~~");
    expect(body).not.toContain("comments:");
  });
});

describe("splitYamlDocumentMetadata notifications 56 block-scoped inline code and multiline reference titles", () => {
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
    const input = [
      "Paragraph with an unmatched ` tick.",
      "",
      "{>>Root comment with `code` and snippet:",
      "~~~<<}{#c1}",
      "",
      ...endmatter,
    ].join("\n");
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain("Paragraph with an unmatched ` tick.");
    expect(body).toContain("Root comment with `code` and snippet:");
    expect(body).not.toContain("comments:");
  });

  it("tracks a reference title across physical lines", () => {
    const input = [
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
    const { body, endmatter: parsed } = splitYamlDocumentMetadata(input);
    expect(parsed).toContain("c1:");
    expect(body).toContain('  "long\n  title"');
    expect(body).toContain("   example\n   ~~~");
    expect(body).not.toContain("comments:");
  });
});
