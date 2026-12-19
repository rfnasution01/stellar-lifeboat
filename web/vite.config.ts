import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    // The Stellar SDK alone is ~675 kB and cannot be split further.
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        // Keep the two big libraries out of the app code, so they cache on their own.
        manualChunks: (id) => {
          if (id.includes('@stellar/stellar-sdk')) return 'stellar';
          if (id.includes('@noble/post-quantum')) return 'post-quantum';
        },
      },
    },
  },
});
