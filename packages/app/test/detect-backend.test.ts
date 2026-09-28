import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearStoredToken,
  detectBackend,
  getStoredToken,
  ingestAndScrubTokenFromUrl,
  ROUGHDRAFT_STORAGE_TOKEN_KEY,
  setStoredToken,
} from "../src/detect-backend";
import { ApiBackend } from "../src/api-backend";
import { LocalStorageBackend } from "../src/local-storage-backend";

describe("detect-backend token handling", () => {
  let mockStore: Map<string, string>;

  beforeEach(() => {
    mockStore = new Map();
    const mockStorage: Storage = {
      getItem: (key: string) => mockStore.get(key) ?? null,
      setItem: (key: string, value: string) =>
        mockStore.set(key, String(value)),
      removeItem: (key: string) => {
        mockStore.delete(key);
      },
      clear: () => {
        mockStore.clear();
      },
      key: (index: number) => Array.from(mockStore.keys())[index] ?? null,
      get length() {
        return mockStore.size;
      },
    };

    Object.defineProperty(window, "localStorage", {
      value: mockStorage,
      writable: true,
      configurable: true,
    });

    window.history.replaceState({}, "", "/");
  });

  afterEach(() => {
    mockStore.clear();
    vi.restoreAllMocks();
  });

  it("gets and sets stored token in localStorage", () => {
    expect(getStoredToken()).toBe("");

    setStoredToken("test-token-123");
    expect(window.localStorage.getItem(ROUGHDRAFT_STORAGE_TOKEN_KEY)).toBe(
      "test-token-123",
    );
    expect(getStoredToken()).toBe("test-token-123");

    // Setting empty token clears it
    setStoredToken("   ");
    expect(getStoredToken()).toBe("");
    expect(
      window.localStorage.getItem(ROUGHDRAFT_STORAGE_TOKEN_KEY),
    ).toBeNull();
  });

  it("clears stored token", () => {
    setStoredToken("test-token");
    expect(getStoredToken()).toBe("test-token");

    clearStoredToken();
    expect(getStoredToken()).toBe("");
    expect(
      window.localStorage.getItem(ROUGHDRAFT_STORAGE_TOKEN_KEY),
    ).toBeNull();
  });

  it("ingests token from URL, saves to localStorage, and scrubs token from address bar", () => {
    window.history.replaceState(
      {},
      "Test",
      "/notes/test.md?token=secret123&other=val",
    );

    const token = ingestAndScrubTokenFromUrl();
    expect(token).toBe("secret123");
    expect(getStoredToken()).toBe("secret123");

    // Check that URL in history was scrubbed of token but kept other params
    expect(window.location.search).toBe("?other=val");
    expect(window.location.pathname).toBe("/notes/test.md");
  });

  it("ingests and scrubs token when token is the only param", () => {
    window.history.replaceState({}, "Test", "/?token=onlytoken");

    const token = ingestAndScrubTokenFromUrl();
    expect(token).toBe("onlytoken");
    expect(getStoredToken()).toBe("onlytoken");
    expect(window.location.search).toBe("");
  });

  it("falls back to stored token when no URL token is present", () => {
    setStoredToken("existing-token");
    window.history.replaceState({}, "Test", "/notes/doc.md");

    const token = ingestAndScrubTokenFromUrl();
    expect(token).toBe("existing-token");
  });

  it("detectBackend passes stored token to ApiBackend and sends Authorization header to /api/status", async () => {
    setStoredToken("auth-token-456");

    let capturedHeaders: HeadersInit | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/api/status")) {
        capturedHeaders = init?.headers;
        return new Response(
          JSON.stringify({
            backend: "local-files",
            projectDir: "/home/guid/CoS_brain/projects",
            stateless: false,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("Not found", { status: 404 });
    });

    const backend = await detectBackend();
    expect(backend).toBeInstanceOf(ApiBackend);
    expect(backend.info.token).toBe("auth-token-456");
    expect((capturedHeaders as Record<string, string>).Authorization).toBe(
      "Bearer auth-token-456",
    );
  });

  it("falls back to local storage without throwing when /api/status returns 401", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      return new Response(
        JSON.stringify({ error: "Unauthorized: valid token required" }),
        { status: 401, headers: { "Content-Type": "application/json" } },
      );
    });

    const backend = await detectBackend();
    expect(backend).toBeInstanceOf(LocalStorageBackend);
  });
});
