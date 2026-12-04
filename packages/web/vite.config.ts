import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3480',
        changeOrigin: true,
      },
      '/llms.txt': {
        target: 'http://localhost:3480',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('lucide-react')) return 'icons-vendor';
          if (id.includes('@radix-ui')) return 'radix-vendor';
          if (id.includes('@dnd-kit') || id.includes('react-resizable-panels') || id.includes('motion')) {
            return 'motion-dnd-vendor';
          }
          if (id.includes('react-dom') || id.includes('/react/') || id.includes('\\react\\') || id.includes('zustand')) {
            return 'react-vendor';
          }
          return undefined;
        },
      },
    },
  },
});
