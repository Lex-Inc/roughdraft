import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiBackend } from "../src/api-backend";

describe("ApiBackend auth and launch", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("manages auth token and provides Authorization header", () => {
    const backend = new ApiBackend({
      kind: "local-files",
      label: "Local",
      detail: "disk",
      token: "initial-token",
    });

    expect(backend.getAuthToken()).toBe("initial-token");

    backend.setAuthToken("updated-token");
    expect(backend.getAuthToken()).toBe("updated-token");
  });

  it("includes Authorization header in fetch requests when token is set", async () => {
    const backend = new ApiBackend({
      kind: "local-files",
      label: "Local",
      detail: "disk",
      token: "secret-token",
    });

    let capturedHeaders: HeadersInit | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      capturedHeaders = init?.headers;
      return new Response(
        JSON.stringify({
          id: "test",
          title: "Test",
          content: "# Hello",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const doc = await backend.getMarkdownFile("test.md");
    expect(doc.content).toBe("# Hello");
    expect(capturedHeaders).toBeDefined();
    expect((capturedHeaders as Record<string, string>).Authorization).toBe(
      "Bearer secret-token",
    );
  });

  it("triggers onUnauthorized handler when server returns 401", async () => {
    const backend = new ApiBackend({
      kind: "local-files",
      label: "Local",
      detail: "disk",
      token: "bad-token",
    });

    const unauthorizedHandler = vi.fn();
    backend.onUnauthorized(unauthorizedHandler);

    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    });

    await expect(backend.getMarkdownFile("test.md")).rejects.toThrow();
    expect(unauthorizedHandler).toHaveBeenCalledTimes(1);
  });

  it("can unsubscribe onUnauthorized handler", async () => {
    const backend = new ApiBackend({
      kind: "local-files",
      label: "Local",
      detail: "disk",
    });

    const handler = vi.fn();
    const unsubscribe = backend.onUnauthorized(handler);

    unsubscribe();

    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    });

    await expect(backend.getMarkdownFile("test.md")).rejects.toThrow();
    expect(handler).not.toHaveBeenCalled();
  });

  it("sends launch request with authorization header and JSON body", async () => {
    const backend = new ApiBackend({
      kind: "local-files",
      label: "Local",
      detail: "disk",
      token: "launch-token",
    });

    let requestedUrl: string | undefined;
    let requestInit: RequestInit | undefined;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      requestedUrl = String(input);
      requestInit = init;
      return new Response(
        JSON.stringify({
          ok: true,
          url: "http://192.168.2.70:4317/notes/plan.md",
          path: "/home/guid/CoS_brain/projects/plan.md",
          delivered: true,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const result = await backend.launch(
      "/home/guid/CoS_brain/projects/plan.md",
    );
    expect(result.ok).toBe(true);
    expect(result.url).toBe("http://192.168.2.70:4317/notes/plan.md");
    expect(requestedUrl).toContain("/api/launch");
    expect(requestInit?.method).toBe("POST");
    expect((requestInit?.headers as Record<string, string>).Authorization).toBe(
      "Bearer launch-token",
    );
    expect(JSON.parse(requestInit?.body as string)).toEqual({
      path: "/home/guid/CoS_brain/projects/plan.md",
    });
  });
});
