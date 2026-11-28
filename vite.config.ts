import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { fontPreload } from "./vite/fontPreload.ts";

export default defineConfig({
  server: { strictPort: true },
  plugins: [react(), cloudflare({ viteEnvironment: { name: "worker" } }), fontPreload()],
});
