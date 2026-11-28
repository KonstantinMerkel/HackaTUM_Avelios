import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    env: {
      DATABASE_URL: ":memory:",
      LLM_MOCK: "1",
      EMBEDDINGS: "hash",
    },
  },
});
