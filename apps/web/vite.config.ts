import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:8788"
    }
  },
  preview: {
    port: 4174,
    proxy: {
      "/api": "https://opencode-cloud.tailc05169.ts.net:10000"
    }
  }
});
