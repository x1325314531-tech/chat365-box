import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

import path from 'path'
// https://vitejs.dev/config/
export default defineConfig(({ command, mode }) => {
  return {
    // 项目插件
    plugins: [
      vue({
        template: {
          compilerOptions: {
            isCustomElement: (tag) => tag === 'webview' // 将 <webview> 视为原生元素
          }
        }
      }),
    ],
    // 基础配置
    base: './',
    publicDir: 'public',
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
      },
    },
    server: {
      port: 8080,
      proxy: {
        '/box': {
          // 本地联调：与本机/局域网后端一致（无后端时请改为可访问的 API 根地址）
          //target: 'http://192.168.3.18:38080/box',
          target: 'https://chat365.cc/api/box',   
          changeOrigin: true,
          ws: true,
          rewrite: (path) => path.replace(/^\/box/, ''),
        },
      }
    },
    css: {
      preprocessorOptions: {
        less: {
          modifyVars: {
            '@border-color-base': '#dce3e8',
          },
          javascriptEnabled: true,
        },
      },
    },
    build: {
      outDir: 'dist',
      assetsDir: 'assets',
      assetsInlineLimit: 15360,
      cssCodeSplit: true,
      brotliSize: false,
      sourcemap: false,
      minify: 'terser',
      terserOptions: {
        compress: {
          // 生产环境去除console及debug
          drop_console: false,
          drop_debugger: true,
        },
      },
      // 定义 Rollup 打包的多个入口文件，包括主应用和性能监控独立页面。input是 Rollup 的一个核心选项，用于定义应用程序的入口点（或称为“输入”）。
      // 这个 rollupOptions.input 配置告诉 Vite 构建两个独立的“应用程序”或“页面”
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          performanceMonitor: path.resolve(__dirname, 'src/standalone/performance-monitor.html'),
        },
      },
    },
  }
})

