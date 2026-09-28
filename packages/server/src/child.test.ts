import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseChildArgs } from "./child";
import { ROUGHDRAFT_DEFAULT_PORT, ROUGHDRAFT_PORT_ENV } from "./network";

describe("parseChildArgs", () => {
  it("defaults to ROUGHDRAFT_DEFAULT_PORT when no args or env vars are given", () => {
    const result = parseChildArgs([], {});
    expect(result.port).toBe(ROUGHDRAFT_DEFAULT_PORT);
    expect(result.projectDir).toBeUndefined();
  });

  it("reads port from ROUGHDRAFT_PORT in env when not in argv", () => {
    const result = parseChildArgs([], { [ROUGHDRAFT_PORT_ENV]: "5555" });
    expect(result.port).toBe(5555);
  });

  it("reads port from PORT in env as fallback", () => {
    const result = parseChildArgs([], { PORT: "6666" });
    expect(result.port).toBe(6666);
  });

  it("overrides env port when --port flag is explicitly passed", () => {
    const result = parseChildArgs(["--port", "7777"], {
      [ROUGHDRAFT_PORT_ENV]: "5555",
      PORT: "6666",
    });
    expect(result.port).toBe(7777);
  });

  it("parses --project-dir flag to an absolute path", () => {
    const result = parseChildArgs(["--project-dir", "my-project"], {});
    expect(result.projectDir).toBe(path.resolve("my-project"));
  });

  it("throws error when --port value is missing", () => {
    expect(() => parseChildArgs(["--port"], {})).toThrow(
      "Missing value for --port",
    );
  });

  it("throws error when --port value is invalid or non-positive", () => {
    expect(() => parseChildArgs(["--port", "abc"], {})).toThrow(
      "Invalid port: abc",
    );
    expect(() => parseChildArgs(["--port", "-10"], {})).toThrow(
      "Invalid port: -10",
    );
    expect(() => parseChildArgs(["--port", "0"], {})).toThrow(
      "Invalid port: 0",
    );
  });

  it("throws error when --project-dir value is missing", () => {
    expect(() => parseChildArgs(["--project-dir"], {})).toThrow(
      "Missing value for --project-dir",
    );
  });
});
