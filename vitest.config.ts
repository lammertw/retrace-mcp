import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/__tests__/**/*.test.ts"],
    // better-sqlite3 native bindings crash in worker threads (ERR_IPC_CHANNEL_CLOSED).
    // Use forks pool (child_process.fork) instead for native module compatibility.
    pool: "forks",
  },
});
