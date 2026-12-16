import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig({
  root: "apps/web",
  plugins: [tailwindcss()],
  build: { outDir: "../../dist", emptyOutDir: true },
});
