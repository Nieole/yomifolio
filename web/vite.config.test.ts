/**
 * 守卫生产构建的首屏：从入口沿静态 import 加载的 chunk 只能装入口静态可达的模块，且总量不超出预算。
 * 断言落在真实构建产物上而不是分包配置上——分组给出的组名都对时，rolldown 仍会把组内模块的依赖一并
 * 收进该组（includeDependenciesRecursively），让只属于懒加载路由的包混进首屏 chunk。
 */

import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { build, type Plugin } from 'vite'
import { beforeAll, describe, expect, it, vi } from 'vitest'

const webDir = dirname(fileURLToPath(import.meta.url))

/**
 * 首屏 JS 的 gzip 总量上限（字节）。在当前产物上留约一成余量：业务代码静态 import 了重型库时，
 * 模块仍从入口可达，只有这条预算会红。首屏确有必要变大时，在同一改动里调高它并在提交说明里写明原因。
 */
const FIRST_LOAD_GZIP_BUDGET = 151 * 1024

interface FirstLoadReport {
  firstLoadChunks: string[]
  unreachableModules: string[]
  gzipBytes: number
}

/** 按生产模式不落盘地构建一次，返回首屏 chunk、其中不从入口静态可达的模块（打包器的虚拟模块除外）与 gzip 总量。 */
async function buildFirstLoadReport(): Promise<FirstLoadReport> {
  let report: FirstLoadReport | undefined
  const probe: Plugin = {
    name: 'first-load-probe',
    generateBundle(_options, bundle) {
      const chunks = new Map(
        Object.values(bundle)
          .filter((output) => output.type === 'chunk')
          .map((chunk) => [chunk.fileName, chunk]),
      )
      const entries = [...chunks.values()].filter((chunk) => chunk.isEntry)

      const reachable = new Set<string>()
      const pendingModules = entries.flatMap((chunk) => (chunk.facadeModuleId ? [chunk.facadeModuleId] : []))
      while (pendingModules.length > 0) {
        const id = pendingModules.pop()!
        if (reachable.has(id)) continue
        reachable.add(id)
        pendingModules.push(...(this.getModuleInfo(id)?.importedIds ?? []))
      }

      const firstLoad = new Set<string>()
      const pendingChunks = entries.map((chunk) => chunk.fileName)
      while (pendingChunks.length > 0) {
        const fileName = pendingChunks.pop()!
        if (firstLoad.has(fileName)) continue
        firstLoad.add(fileName)
        pendingChunks.push(...(chunks.get(fileName)?.imports ?? []))
      }

      const firstLoadChunks = [...firstLoad].flatMap((fileName) => chunks.get(fileName) ?? [])
      report = {
        firstLoadChunks: firstLoadChunks.map((chunk) => chunk.fileName),
        unreachableModules: firstLoadChunks.flatMap((chunk) =>
          Object.keys(chunk.modules).filter((id) => !id.startsWith('\0') && !reachable.has(id)),
        ),
        gzipBytes: firstLoadChunks.reduce((sum, chunk) => sum + gzipSync(chunk.code).length, 0),
      }
    },
  }

  // vitest 把 NODE_ENV 设成 test，vite 会照此打包 React 的开发版；按生产构建才与上线产物一致。
  vi.stubEnv('NODE_ENV', 'production')
  try {
    await build({
      mode: 'production',
      root: webDir,
      configFile: resolve(webDir, 'vite.config.ts'),
      logLevel: 'silent',
      build: { write: false },
      plugins: [probe],
    })
  } finally {
    vi.unstubAllEnvs()
  }
  if (!report) throw new Error('first-load probe did not run')
  return report
}

describe('production build first load', () => {
  let report: FirstLoadReport

  beforeAll(async () => {
    report = await buildFirstLoadReport()
  }, 120_000)

  it('only carries modules statically reachable from the entry', () => {
    expect(report.firstLoadChunks.length).toBeGreaterThan(1)
    expect(report.unreachableModules.map((id) => id.replace(/^.*\/node_modules\//, ''))).toEqual([])
  })

  it('stays within the gzip budget', () => {
    expect(report.gzipBytes, `first-load JS is ${(report.gzipBytes / 1024).toFixed(1)} KiB gzip`).toBeLessThanOrEqual(
      FIRST_LOAD_GZIP_BUDGET,
    )
  })
})
