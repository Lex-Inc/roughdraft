import type { StorageBackend } from "./storage";
import { ApiBackend } from "./api-backend";
import { LocalStorageBackend } from "./local-storage-backend";
import { RemoteBackend } from "./remote-backend";

interface StatusPayload {
  backend?: string;
  projectDir?: string;
  stateless?: boolean;
  capabilities?: { remoteDocuments?: boolean };
}

export const ROUGHDRAFT_STORAGE_TOKEN_KEY = "roughdraft_token";

export function getStoredToken(): string {
  if (typeof window === "undefined") return "";
  try {
    return (
      window.localStorage.getItem(ROUGHDRAFT_STORAGE_TOKEN_KEY)?.trim() ?? ""
    );
  } catch {
    return "";
  }
}

export function setStoredToken(token: string): void {
  if (typeof window === "undefined") return;
  try {
    const trimmed = token.trim();
    if (trimmed.length > 0) {
      window.localStorage.setItem(ROUGHDRAFT_STORAGE_TOKEN_KEY, trimmed);
    } else {
      window.localStorage.removeItem(ROUGHDRAFT_STORAGE_TOKEN_KEY);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function clearStoredToken(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(ROUGHDRAFT_STORAGE_TOKEN_KEY);
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function ingestAndScrubTokenFromUrl(): string {
  if (typeof window === "undefined") return "";
  const params = new URLSearchParams(window.location.search);
  const urlToken = params.get("token")?.trim();

  if (urlToken && urlToken.length > 0) {
    setStoredToken(urlToken);
    try {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete("token");
      window.history.replaceState({}, document.title, cleanUrl.toString());
    } catch {
      // Ignore history errors in non-browser or test environments
    }
    return urlToken;
  }

  return getStoredToken();
}

export async function detectBackend(): Promise<StorageBackend> {
  if (import.meta.env.VITE_PREVIEW_WEB === "1") {
    return new LocalStorageBackend();
  }

  const sessionId = readSessionIdFromUrl();
  const token = ingestAndScrubTokenFromUrl();

  let statusPayload: StatusPayload | null = null;

  try {
    const headers: Record<string, string> = {};
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch("/api/status", { headers });
    if (res.ok) {
      statusPayload = (await res.json()) as StatusPayload;
    } else if (res.status === 401) {
      const error = new Error("Unauthorized: valid token required");
      (error as { status?: number }).status = 401;
      throw error;
    }
  } catch (error) {
    if ((error as { status?: number })?.status === 401) {
      throw error;
    }
    // network error — no server available
  }

  if (statusPayload) {
    if (sessionId && statusPayload.capabilities?.remoteDocuments) {
      try {
        return await RemoteBackend.create(sessionId, token);
      } catch (error) {
        console.error("Could not initialize remote backend:", error);
        throw error;
      }
    }

    if (statusPayload.backend === "local-files") {
      return new ApiBackend({
        kind: "local-files",
        label: "Local files",
        detail: statusPayload.stateless
          ? "Open a markdown file"
          : "Markdown file on disk",
        projectPath: statusPayload.projectDir,
        token: token || undefined,
      });
    }
  }

  return new LocalStorageBackend();
}

function readSessionIdFromUrl(): string | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const session = params.get("session")?.trim();
  return session && session.length > 0 ? session : null;
}
