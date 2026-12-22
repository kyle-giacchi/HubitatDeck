import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Parallel workers race to rename the same Stream Deck log file and fail at random.
    fileParallelism: false,
  },
});
