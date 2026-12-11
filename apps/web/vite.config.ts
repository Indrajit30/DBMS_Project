import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
export default defineConfig({
  base: "/",
  server: {
    proxy: { "/api": process.env.API_PROXY_TARGET || "http://127.0.0.1:3000" },
  },
  build: {
    rollupOptions: {
      input: Object.fromEntries(
        [
          "index.html",
          "shop/index.html",
          "warehouse/index.html",
          "manager/index.html",
        ].map((path) => [path, fileURLToPath(new URL(path, import.meta.url))]),
      ),
    },
  },
});
