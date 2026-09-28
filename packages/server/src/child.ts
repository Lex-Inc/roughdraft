import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "./index.js";
import { resolvePort, ROUGHDRAFT_DEFAULT_PORT } from "./network.js";

export interface ParsedChildArgs {
  port: number;
  projectDir?: string;
}

export function parseChildArgs(
  argv: string[],
  env: NodeJS.ProcessEnv = process.env,
): ParsedChildArgs {
  let port = resolvePort(env, ROUGHDRAFT_DEFAULT_PORT);
  let projectDir: string | undefined;

  for (let index = 0; index < argv.length; index += 1) {
    const current = argv[index];
    if (current === "--port") {
      const value = argv[index + 1];
      if (!value) {
        throw new Error("Missing value for --port");
      }
      const parsed = Number.parseInt(value, 10);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error(`Invalid port: ${value}`);
      }
      port = parsed;
      index += 1;
      continue;
    }

    if (current === "--project-dir") {
      const value = argv[index + 1];
      if (!value) {
        throw new Error("Missing value for --project-dir");
      }
      projectDir = path.resolve(value);
      index += 1;
    }
  }

  return { port, projectDir };
}

export async function runChild(
  argv: string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const { port, projectDir } = parseChildArgs(argv, env);
  await createServer(port, projectDir);
}

const isDirectExecution =
  Boolean(process.argv[1]) &&
  !process.argv[1].includes("vitest") &&
  (path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) ||
    process.argv[1].endsWith("/child.js") ||
    process.argv[1].endsWith("/child.ts"));

if (isDirectExecution) {
  try {
    await runChild();
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "Failed to start Roughdraft.",
    );
    process.exit(1);
  }
}
