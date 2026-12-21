import { defineConfig } from "vite";
import basicSsl from "@vitejs/plugin-basic-ssl";

// `npm run dev:pad` serves HTTPS on the LAN so an Android pad can open the camera.
export default defineConfig(({ mode }) => ({
  base: "./",
  plugins: mode === "pad" ? [basicSsl()] : [],
}));
