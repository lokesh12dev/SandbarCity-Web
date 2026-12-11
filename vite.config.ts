import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 2000,
  },
  server: { port: 5173 },
  assetsInclude: ['**/*.ktx2', '**/*.glb', '**/*.gltf'],
});
