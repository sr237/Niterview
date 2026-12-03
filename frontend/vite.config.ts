import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

const frontendSource = fileURLToPath(new URL("./src", import.meta.url));

export default defineConfig({
  root: frontendSource,
  plugins: [tailwindcss()],
  resolve: {
    alias: { "@": frontendSource },
  },
  build: { outDir: "../dist", emptyOutDir: true },
});
