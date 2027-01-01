/**
 * 业务说明：本文件是前端构建配置，负责把 React、Tailwind 和开发代理装配成可本地调试、可生产打包的应用。
 * 它影响资料库、阅读器、设置页等所有前端页面的加载方式，并通过 chunk 拆分控制首屏资源和白屏风险。
 * 维护时应重点关注 vendor 分包、React 运行时依赖顺序、后端 API 代理和生产构建产物是否仍能被 Go 服务静态托管。
 */

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { mcpDocsPlugin } from './vite-plugins/mcpDocs'
import { offlineShellPlugin } from './vite-plugins/offlineShell'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [tailwindcss(), react(), mcpDocsPlugin(), offlineShellPlugin()],
  build: {
    // 浏览器兼容下限，见 mm-adr-0018（docs/adr/0018-browser-support-floor.md）。写死而不用 Vite
    // 的默认值：默认值会随 Vite 升级抬高。CSS 的 cssTarget 未单列，跟随这里。
    target: ['chrome111', 'edge111', 'firefox128', 'safari16.4', 'ios16.4'],
    // import 的图片与字体一律产出文件、不内联成 data URI：服务端 CSP 不放行 data:（cmd/server/main.go 的
    // contentSecurityPolicy），内联了就会被静默拦掉。
    assetsInlineLimit: 0,
    rolldownOptions: {
      output: {
        // 分组按 priority 认领模块，且默认把组内模块的依赖一并收进该组（includeDependenciesRecursively）。
        // 所以 React 运行时核心必须由优先级最高的 react-core 先认领：否则依赖 React 的库所在的组会把
        // React 一起带走，首屏就得加载那个组。其余三方库都单向依赖 react-core；一旦形成跨 chunk 循环，
        // 库会在 React 初始化前调用 React.forwardRef，白屏报 "reading 'forwardRef'"。
        // vite.config.test.ts 在真实构建产物上守着首屏只装入口静态可达的模块。
        codeSplitting: {
          groups: [
            { name: 'react-core', test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 30 },
            // 只被特定懒加载路由用到的重型库各自成组，随路由按需加载。
            { name: 'reactflow', test: /[\\/]node_modules[\\/]@xyflow[\\/]/, priority: 20 }, // 系列关系图谱页
            { name: 'virtuoso', test: /[\\/]node_modules[\\/]react-virtuoso[\\/]/, priority: 20 }, // 阅读器的 Webtoon 虚拟滚动
            { name: 'vendor', test: /[\\/]node_modules[\\/]/, priority: 10 },
          ],
        },
      },
    },
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      }
    }
  }
})
