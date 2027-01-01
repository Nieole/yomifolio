import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

// 初次加载入口、语言包时 SW 尚未接管页面。把阅读所需的产物写入安装清单，哈希改变也会触发 SW 更新。
export function offlineShellPlugin(): Plugin {
  return {
    name: 'offline-shell',
    apply: 'build',
    async writeBundle(options, bundle) {
      if (!options.dir) return
      const assets = new Set<string>()
      function collect(name: string) {
        if (assets.has(name)) return
        assets.add(name)
        const file = bundle[name]
        if (file?.type === 'chunk') file.imports.forEach(collect)
      }
      for (const file of Object.values(bundle)) {
        if (file.type === 'chunk' && (file.isEntry || /\/(?:pages\/(?:BookReader|OfflineShelf)\.tsx|i18n\/locales\/[^/]+\.ts)$/.test(file.facadeModuleId ?? ''))) {
          collect(file.fileName)
        }
        if (file.fileName.endsWith('.css')) collect(file.fileName)
      }
      const worker = resolve(options.dir, 'sw.js')
      const source = await readFile(worker, 'utf8')
      const files = [...assets].sort().map(name => '/' + name)
      await writeFile(worker, source.replace('/* offline-assets */', '...' + JSON.stringify(files) + ','))
    },
  }
}
