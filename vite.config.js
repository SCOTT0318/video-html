import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
import { localMaterials } from "./dev/materials.js";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  server: {
    fs: {
      deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/.local-materials/**",
        "**/음향·영상 회의/**"]
    }
  },
  plugins: [{
    name: "local-materials",
    configureServer(server) {
      server.middlewares.use(localMaterials(projectRoot));
    }
  }]
});
