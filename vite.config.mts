import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "react-native": "react-native-web",
    },
  },
  test: {
    environment: "jsdom",
    watch: false,
    include: ["clients/**/*.test.(ts|tsx)", "scripts/**/*.test.ts", "server/**/*.test.ts"],
    setupFiles: ["scripts/tests/testSetup.ts"],
    maxWorkers: process.env.CI === "true" ? 4 : undefined,
  },
});
