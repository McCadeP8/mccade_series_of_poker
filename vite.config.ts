import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Built for GitHub Pages, which serves the game under the repository's name.
export default defineConfig(({ command, isPreview }) => ({
  base: command === "build" || isPreview ? "/mccade_series_of_poker/" : "/",
  plugins: [react()],
  server: { port: 5173, strictPort: true },
}));
