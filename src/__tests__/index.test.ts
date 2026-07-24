import { describe, it, expect } from "vitest";
import { execFileSync, spawn, spawnSync } from "child_process";
import path from "path";
import fs from "fs";
import os from "os";

const CLI_PATH = path.resolve(__dirname, "../../dist/index.js");

describe("CLI flags", () => {
  it("--version outputs version and exits 0", () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../package.json"), "utf-8"));
    const output = execFileSync("node", [CLI_PATH, "--version"], { encoding: "utf-8" });
    expect(output.trim()).toBe(`retrace-mcp v${pkg.version}`);
  });

  it("--help outputs usage and exits 0", () => {
    const output = execFileSync("node", [CLI_PATH, "--help"], { encoding: "utf-8" });
    expect(output).toContain("Usage:");
    expect(output).toContain("--db-path");
    expect(output).toContain("--version");
    expect(output).toContain("--help");
  });

  it("--db-path creates database at custom path", async () => {
    const dbPath = path.join(os.tmpdir(), `retrace-cli-test-${Date.now()}.db`);
    const child = spawn("node", [CLI_PATH, "--db-path", dbPath], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error("Timed out waiting for startup message"));
        }, 3000);

        child.stderr.on("data", (chunk) => {
          const output = chunk.toString();
          if (output.includes(`logging to ${dbPath}`)) {
            clearTimeout(timer);
            resolve();
          }
        });

        child.on("error", (err) => {
          clearTimeout(timer);
          reject(err);
        });
      });

      expect(fs.existsSync(dbPath)).toBe(true);
    } finally {
      child.kill("SIGTERM");
      try { fs.rmSync(dbPath); } catch {}
      try { fs.rmSync(dbPath + "-wal"); } catch {}
      try { fs.rmSync(dbPath + "-shm"); } catch {}
    }
  });

  it("--db-path without value exits with error", () => {
    const child = spawnSync("node", [CLI_PATH, "--db-path"], {
      encoding: "utf-8",
    });
    expect(child.status).toBe(1);
    expect(child.stderr).toContain("Error: --db-path requires a value.");
  });
});
