/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": {
        target: loadEnv("development", ".", "SEATVERSE_DEV_").SEATVERSE_DEV_API || "http://127.0.0.1:8000",
        changeOrigin: true,
        ws: true,
      },
    },
  },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 500,
    rolldownOptions: {
      output: {
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            {
              name: "react",
              test: /node_modules[\\/](?:react|react-dom|scheduler|react-router)[\\/]/,
              priority: 50,
            },
            {
              name: "three-core",
              test: /node_modules[\\/]three[\\/]build[\\/]three\.core\.js/,
              priority: 40,
            },
            {
              name: "three",
              test: /node_modules[\\/]three[\\/]/,
              priority: 35,
            },
            {
              name: "three-stdlib",
              test: /node_modules[\\/]three-stdlib[\\/]/,
              priority: 30,
            },
            {
              name: "r3f",
              test: /node_modules[\\/]@react-three[\\/]fiber/,
              priority: 25,
            },
            {
              name: "drei",
              test: /node_modules[\\/](?:@react-three[\\/]drei|troika-.*|camera-controls|maath|suspend-react|react-use-measure)[\\/]/,
              priority: 20,
            },
          ],
        },
      },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    css: false,
  },
});
