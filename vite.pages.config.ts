import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Static client build for https://pyw31337.github.io/cha/
export default defineConfig({
  base: "/cha/",
  resolve: { tsconfigPaths: true },
  plugins: [
    tailwindcss(),
    tanstackStart({
      spa: { enabled: true },
      client: { base: "/cha/" },
    }),
    viteReact(),
  ],
});
