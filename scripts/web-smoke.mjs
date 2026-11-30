// 冒烟检查前端生产构建：静态托管 web/dist（只把 /api/auth/status 模拟成「未登录」），无头 Chrome 打开
// 首页，判登录页渲染出来、没有未捕获异常；再在页面里动态 import 每个 JS chunk，判模块求值不报错——
// 分包成环时三方库会在 React 初始化前调用 React.forwardRef，白屏就发生在求值那一刻。
// 用法：node scripts/web-smoke.mjs [dist 目录，默认 web/dist]；Chrome 找不到时用 CHROME_PATH 指定。

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openHeadlessPage } from './lib/cdp.mjs'

const dist = resolve(process.argv[2] ?? join(fileURLToPath(new URL('..', import.meta.url)), 'web', 'dist'))
const TYPES = {
  '.css': 'text/css', '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2',
}

function serve() {
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost')
    if (pathname === '/api/auth/status') {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ setup_required: false, authenticated: false }))
    }
    if (pathname.startsWith('/api/')) {
      res.writeHead(404, { 'content-type': 'application/json' })
      return res.end('{"error":"not mocked by web-smoke"}')
    }
    // 资源文件照原样发，其余路径回 index.html，与 Go 服务托管 SPA 的方式一致。
    const file = resolve(dist, `.${decodeURIComponent(pathname)}`)
    const isAsset = file.startsWith(dist + sep) && existsSync(file) && statSync(file).isFile()
    const target = isAsset ? file : join(dist, 'index.html')
    res.writeHead(200, { 'content-type': TYPES[extname(target)] ?? 'application/octet-stream' })
    res.end(readFileSync(target))
  })
  return new Promise((ready) => server.listen(0, '127.0.0.1', () => ready(server)))
}

async function main() {
  if (!existsSync(join(dist, 'index.html'))) throw new Error(`${dist} 下没有 index.html：先在 web/ 跑 npm run build`)
  const chunks = readdirSync(join(dist, 'assets')).filter((name) => name.endsWith('.js'))
  const server = await serve()
  const page = await openHeadlessPage()
  try {
    await page.navigate(`http://127.0.0.1:${server.address().port}/`)
    const problems = []
    try {
      await page.waitFor(`document.querySelector('#root input[type=password]') !== null`, { label: '登录页的密码框' })
      // 逐个 import 而不是 Promise.all：一个 chunk 求值失败时，报告里能看清是哪一个。
      const failed = await page.evaluate(`(async () => {
        const failed = []
        for (const name of ${JSON.stringify(chunks)}) {
          try { await import('/assets/' + name) } catch (error) { failed.push(name + ': ' + error) }
        }
        return failed
      })()`)
      problems.push(...failed.map((text) => `chunk 求值失败：${text}`))
    } catch (error) {
      problems.push(error.message)
    }
    problems.unshift(...page.exceptions.map((text) => `未捕获异常：${text}`))
    for (const text of page.consoleErrors) console.log(`console.error（不判失败）：${text}`)
    if (problems.length > 0) {
      for (const text of problems) console.log(text)
      return 1
    }
    console.log(`登录页已渲染，${chunks.length} 个 chunk 求值无误`)
    return 0
  } finally {
    await page.close()
    server.close()
  }
}

const deadline = setTimeout(() => {
  console.log('冒烟检查 90 秒内没有结束')
  process.exit(1)
}, 90_000)
main().then(
  (code) => {
    clearTimeout(deadline)
    process.exitCode = code
  },
  (error) => {
    clearTimeout(deadline)
    console.log(error.message)
    process.exitCode = 1
  },
)
