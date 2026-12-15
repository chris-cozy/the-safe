import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const api = process.env.SAFE_API_URL || "http://127.0.0.1:3001";

export default defineConfig({
  plugins: [react()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "react", test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 2 },
            { name: "charts", test: /[\\/]node_modules[\\/]recharts[\\/]/ }
          ]
        }
      }
    }
  },
  server: {
    proxy: {
      "/api": api,
      "/health": api
    }
  }
});
