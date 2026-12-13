import { defineConfig } from 'vite';

// base: './' 로 두면 정적 배포(파일 서빙)에도 그대로 쓸 수 있다.
import { resolve } from 'path';

export default defineConfig({
  base: './',
  server: {
    host: true,
    open: true,
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        editor: resolve(__dirname, 'editor.html'),
      },
    },
  },
});
