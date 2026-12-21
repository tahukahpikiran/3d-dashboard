import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        // Pisahkan vendor besar agar bisa di-cache terpisah dari kode aplikasi:
        // perubahan panel/aplikasi tidak memaksa HP mengunduh ulang three/react.
        // Panel modal di-lazy lewat React.lazy di App.jsx, jadi chunk-nya
        // baru diunduh saat modal pertama dibuka.
        manualChunks(id) {
          if (id.includes('node_modules/three/')) return 'three';
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
          if (id.includes('node_modules/lucide-react/')) return 'icons';
          return undefined;
        },
      },
    },
  },
});
