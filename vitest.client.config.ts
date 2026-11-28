import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  define: { __BUILD_ID__: JSON.stringify("test") },
  test: {
    environment: "jsdom",
    include: ["src/client/**/*.test.{ts,tsx}", "vite/**/*.test.ts"],
    setupFiles: ["./src/client/test-setup.ts"],
  },
});
