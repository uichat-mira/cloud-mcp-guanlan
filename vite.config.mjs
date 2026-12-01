import { defineConfig } from "vite";
export default defineConfig({
  esbuild: { jsx: "automatic" },
  build: {
    outDir: "dist/web",
    emptyOutDir: true,
    target: "es2022",
    rollupOptions: {
      input: "src/web/main.tsx",
      output: {
        entryFileNames: "guanlan-assets/management.js",
        chunkFileNames: "guanlan-assets/[name]-[hash].js",
        assetFileNames: "guanlan-assets/management.[ext]",
      },
    },
  },
});
