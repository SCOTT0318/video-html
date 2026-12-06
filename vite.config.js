import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
import { localMaterials } from "./dev/materials.js";
import { localMeetingRecords } from "./dev/meeting-records.js";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  server: {
    fs: {
      deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/.local-materials/**",
        "**/음향·영상 회의/**"]
    }
  },
  plugins: [{
    name: "local-meeting-storage",
    configureServer(server) {
      server.middlewares.use(localMaterials(projectRoot));
      server.middlewares.use(localMeetingRecords(projectRoot));
    }
  }]
});
