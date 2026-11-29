import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// O resultado é UM arquivo (dist/index.html) com CSS, JS, fontes e imagens embutidos:
// abre offline com duplo clique, como pede o frontend-slides.
export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  build: {
    assetsInlineLimit: 100_000_000,
    chunkSizeWarningLimit: 100_000,
  },
  server: { port: 5180, strictPort: true },
});
