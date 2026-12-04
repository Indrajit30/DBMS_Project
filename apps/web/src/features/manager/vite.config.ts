import { defineConfig } from "vite";
// The API runs on port 3000, like the other portals. MANAGER_API overrides it for tests.
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
export default defineConfig({ esbuild: { jsx: "automatic" }, server: { proxy: { "/api": env.MANAGER_API ?? "http://127.0.0.1:3000" } } });
