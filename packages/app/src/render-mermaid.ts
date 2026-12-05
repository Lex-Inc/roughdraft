export type MermaidColorScheme = "light" | "dark";

type MermaidApi = typeof import("mermaid")["default"];

let nextRenderId = 0;
let renderQueue: Promise<void> = Promise.resolve();

async function loadMermaid(): Promise<MermaidApi> {
  const module = await import("mermaid");
  return module.default;
}

export function renderMermaidDiagram(
  source: string,
  colorScheme: MermaidColorScheme,
): Promise<string> {
  const renderId = `roughdraft-mermaid-${++nextRenderId}`;
  const renderTask = renderQueue.then(async () => {
    const mermaid = await loadMermaid();
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      theme: colorScheme === "dark" ? "dark" : "default",
    });
    const zoom = document.body.currentCSSZoom;
    if (!Number.isFinite(zoom) || zoom <= 0 || zoom === 1) {
      const { svg } = await mermaid.render(renderId, source);
      return svg;
    }

    // Mermaid uses viewport measurements as local SVG dimensions. Measure at
    // unit CSS zoom and let the inserted preview inherit the page's zoom.
    const host = document.createElement("div");
    Object.assign(host.style, {
      zoom: String(1 / zoom),
      position: "fixed",
      inset: "0",
      opacity: "0",
      overflow: "hidden",
    });
    host.inert = true;
    document.body.appendChild(host);
    try {
      const { svg } = await mermaid.render(renderId, source, host);
      return svg;
    } finally {
      host.remove();
    }
  });

  renderQueue = renderTask.then(
    () => undefined,
    () => undefined,
  );

  return renderTask;
}

export function resetMermaidRenderStateForTests() {
  nextRenderId = 0;
  renderQueue = Promise.resolve();
}
