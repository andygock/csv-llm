import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import wasm from 'vite-plugin-wasm';
export default defineConfig({
    plugins: [react(), wasm()],
    server: {
        host: '127.0.0.1',
        port: 5173,
        strictPort: false,
    },
});
