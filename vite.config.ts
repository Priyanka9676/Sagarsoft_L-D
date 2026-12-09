/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    strictPort: true, // fail instead of silently picking another port
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    css: false,
    // a whole-app render under load can pass 5 s (the default) without anything being wrong
    testTimeout: 20000,
    // Tests talk to MSW handlers, never the in-app mock, whatever .env says.
    env: { VITE_USE_MOCK: "false" },
  },
});
