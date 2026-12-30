/// <reference types="vitest" />

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import flowbiteReact from "flowbite-react/plugin/vite";
import { readFileSync } from "fs";
import path from "path";
import type { PluginOption } from "vite";
import { defineConfig } from "vitest/config";
import { VitePWA } from "vite-plugin-pwa";

const atRoot = (file: string) => readFileSync(path.resolve(__dirname, "..", file), "utf8");
const rootPackage = JSON.parse(atRoot("package.json")) as { version: string; repository: { url: string } };

/** Release builds include the licence as LICENSE.txt, followed by the notice the forked code requires, and drop console.log, debug and info. */
const licenceText = () => `${atRoot("LICENSE")}\n\n${atRoot("licenses/Proxxied-MIT.txt")}`;
const forRelease: PluginOption = {
  name: "deckcut-release",
  config: (_config, { command }) => (command === "build" ? { esbuild: { pure: ["console.log", "console.debug", "console.info"] } } : undefined),
  configureServer: (server) => {
    server.middlewares.use("/LICENSE.txt", (_request, response) => {
      response.setHeader("Content-Type", "text/plain; charset=utf-8");
      response.end(licenceText());
    });
  },
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "LICENSE.txt", source: licenceText() });
  },
};

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(rootPackage.version),
    __APP_SOURCE__: JSON.stringify(rootPackage.repository.url.replace(/^git\+/, "").replace(/\.git$/, "")),
  },
  // Relative paths, for Electron's file:// protocol
  base: './',
  // Separate caches let two checkouts that share node_modules run at the same time
  cacheDir: process.env.DECKCUT_VITE_CACHE || undefined,
  server: {
    host: true,
    port: 5173,
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${process.env.DECKCUT_API_PORT || 3001}`,
        changeOrigin: true,
      },
    },
  },
  resolve: {
    alias: {
      "@/types": path.resolve(__dirname, "../shared/types.ts"),
      "@": path.resolve(__dirname, "./src"),
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    flowbiteReact(),
    forRelease,
    !process.env.VITEST && VitePWA({
      selfDestroying: true,
      registerType: "autoUpdate",
      includeAssets: ["favicon.ico", "apple-touch-icon.png", "mask-icon.svg"],
      manifest: {
        name: "Deckcut",
        short_name: "Deckcut",
        description: "Print-ready card sheets",
        theme_color: "#14161c",
        icons: [
          {
            src: "pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: "pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg}"],
        // Built-in cardback images are 2-3 MB each
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
    }),
  ],
  test: {
    name: 'client',
    globals: true,
    pool: 'threads',
    environment: 'jsdom',
    setupFiles: [path.resolve(__dirname, './src/vitest.setup.ts')],
    globalSetup: path.resolve(__dirname, './src/test/globalSetup.ts'),
    teardownTimeout: 1000,
    exclude: ['**/node_modules/**', '**/dist/**', 'tests/e2e/**'],
    // Coverage runs are slow
    testTimeout: 120000,
    hookTimeout: 120000,
    retry: 5,
    reporters: ['default', 'hanging-process'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        '**/*.test.{ts,tsx}',
        '**/vitest.setup.ts',
        '**/vite-env.d.ts',
        '**/main.tsx',
        '**/*.worker.ts',
      ],
      reportsDirectory: './coverage',
      skipFull: true,
      thresholds: {
        lines: 80,
        branches: 80,
        functions: 80,
        statements: 80,
      },
      reportOnFailure: true,
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom'],
          'vendor-ui': ['flowbite-react', 'lucide-react', 'swiper', '@use-gesture/react'],
          'vendor-db': ['dexie', 'dexie-react-hooks'],
          'vendor-dnd': ['@dnd-kit/core', '@dnd-kit/modifiers', '@dnd-kit/sortable'],
          'vendor-pixi': ['pixi.js'],
          pdf: ['pdf-lib'],
        },
      },
    },
    // vendor-pixi is about 502 KB and cannot be split further; ProxyBuilderPage is about 551 KB
    chunkSizeWarningLimit: 600,
  },
});
