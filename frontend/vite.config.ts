import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// 仓库根目录（frontend 的上一级），Mock 绘本数据放在根目录 assets/ 下。
// Gate 0 用 server.fs.allow 放行根目录 assets，开发时可直接 import 根目录的
// book.json 与 layers/*.png；打包时 Vite 会把 import 的资源收进产物。
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    fs: {
      allow: [repoRoot],
    },
    proxy: {
      // 开发态将 /api 请求转发到本地 FastAPI（SPEC.md 第 5 节 Base URL）。
      '/api': 'http://127.0.0.1:8000',
    },
  },
  resolve: {
    alias: {
      // @assets 指向仓库根目录的 assets/，与 SPEC.md 的约定一致。
      '@assets': path.resolve(repoRoot, 'assets'),
    },
  },
});
