import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Client unit tests use Vitest; tests/relay.test.mjs runs on node:test.
    include: ["src/**/*.test.{ts,tsx}"],
    environment: "node",
  },
});
