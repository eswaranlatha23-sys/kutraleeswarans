import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// FastAPI serves the built screen: index.html at "/" and every other file under "/static/".
export default defineConfig({
  plugins: [react()],
  base: "/static/",
  build: {
    outDir: "../static",
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // Fixed names instead of hashed ones, so main.py and the tests can name the files.
        entryFileNames: "app.js",
        chunkFileNames: "[name].js",
        assetFileNames: (asset) => (asset.name?.endsWith(".css") ? "styles.css" : "assets/[name][extname]"),
      },
    },
  },
  // `npm run dev` serves the screen with live reload and passes API calls to uvicorn.
  server: {
    open: "/static/",
    proxy: { "/enrollments": "http://127.0.0.1:8000" },
  },
});
