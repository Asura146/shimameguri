import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // tsconfig.json の paths とそろえる。
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
});
