import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Live tests call real services with the keys in .env.local.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["tests/live/**/*.test.ts"],
    testTimeout: 120_000,
  },
});
