// 用无头 Chrome 打开一个页面并经 DevTools 协议驱动它，供冒烟与验收脚本共用；只依赖 Node 自带的
// WebSocket，不装 puppeteer。启动参数里那组关后台网络与功能开关的参数不能省：少了它们，顶层导航到
// 本机回环地址会一直不发请求。

import { spawn } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const FLAGS = [
  '--headless=new', '--disable-gpu', '--no-proxy-server', '--disable-background-networking',
  '--disable-component-update', '--disable-client-side-phishing-detection', '--disable-default-apps',
  '--disable-sync', '--metrics-recording-only', '--no-first-run', '--no-pings', '--disable-domain-reliability',
  '--disable-features=Translate,OptimizationHints,MediaRouter,DialMediaRouteProvider,LocalNetworkAccessChecks,HttpsUpgrades',
  '--password-store=basic', '--use-mock-keychain', '--window-size=1280,900',
]

const CANDIDATES = {
  linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'],
  darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
  win32: [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`,
  ],
}

function findChrome() {
  const found = process.env.CHROME_PATH || (CANDIDATES[process.platform] ?? []).find((path) => existsSync(path))
  if (!found) throw new Error('找不到 Chrome：用环境变量 CHROME_PATH 指定可执行文件')
  return found
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * 启动无头 Chrome 并接管它的默认页面。返回的页面句柄会收集未捕获异常与 console.error；
 * 用完必须 close()，它结束 Chrome 并删掉临时 profile。
 */
export async function openHeadlessPage() {
  // Chrome 在 TMPDIR 下建 SingletonSocket，路径过长会直接 abort，所以 POSIX 上固定用 /tmp。
  const dir = await mkdtemp(join(process.platform === 'win32' ? tmpdir() : '/tmp', 'yomi-cdp-'))
  const chrome = spawn(findChrome(), [...FLAGS, `--user-data-dir=${join(dir, 'profile')}`, '--remote-debugging-port=0', 'about:blank'], {
    env: { ...process.env, TMPDIR: dir },
    stdio: 'ignore',
  })
  const exited = new Promise((resolve) => chrome.once('exit', resolve))
  const killOnExit = () => {
    chrome.kill('SIGKILL')
    rmSync(dir, { recursive: true, force: true })
  }
  process.once('exit', killOnExit)

  const close = async () => {
    process.off('exit', killOnExit)
    chrome.kill('SIGKILL')
    await exited
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }

  try {
    let port
    for (let waited = 0; !port; waited += 100) {
      if (waited > 15_000) throw new Error('Chrome 15 秒内没有打开调试端口')
      await sleep(100)
      port = await readFile(join(dir, 'profile', 'DevToolsActivePort'), 'utf8').then((text) => text.split('\n')[0], () => undefined)
    }
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
    const ws = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true })
      ws.addEventListener('error', () => reject(new Error('连不上 Chrome 的调试 WebSocket')), { once: true })
    })

    let nextId = 0
    const pending = new Map()
    const handlers = new Set()
    const exceptions = []
    const consoleErrors = []
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
      if (message.id !== undefined) {
        pending.get(message.id)?.(message)
        pending.delete(message.id)
        return
      }
      if (message.method === 'Runtime.exceptionThrown') {
        const details = message.params.exceptionDetails
        exceptions.push(details.exception?.description ?? details.text)
      }
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        consoleErrors.push(message.params.args.map((arg) => arg.value ?? arg.description).join(' '))
      }
      for (const handler of handlers) handler(message)
    })

    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = ++nextId
        pending.set(id, (message) => (message.error ? reject(new Error(`${method}: ${message.error.message}`)) : resolve(message.result)))
        ws.send(JSON.stringify({ id, method, params }))
      })

    /** 在页面里求值（会等 Promise），返回可序列化的结果；表达式抛错时这里同样抛错。 */
    const evaluate = async (expression) => {
      const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
      if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
      }
      return result.result.value
    }

    /** 轮询直到表达式为真；期限只覆盖这一个条件，到期抛错并带上 label。 */
    const waitFor = async (expression, { timeoutMs = 15_000, label = expression } = {}) => {
      for (let waited = 0; ; waited += 100) {
        if (await evaluate(expression).catch(() => false)) return
        if (waited >= timeoutMs) throw new Error(`等待超时（${timeoutMs}ms）：${label}`)
        await sleep(100)
      }
    }

    /** 打开 URL 并等到 load 事件。 */
    const navigate = async (url, { timeoutMs = 15_000 } = {}) => {
      let onLoad
      let timer
      try {
        await new Promise((resolve, reject) => {
          onLoad = (message) => message.method === 'Page.loadEventFired' && resolve()
          handlers.add(onLoad)
          timer = setTimeout(() => reject(new Error(`打开 ${url} 超时（${timeoutMs}ms）`)), timeoutMs)
          send('Page.navigate', { url }).then(
            (result) => result.errorText && reject(new Error(`打开 ${url} 失败：${result.errorText}`)),
            reject,
          )
        })
      } finally {
        clearTimeout(timer)
        handlers.delete(onLoad)
      }
    }

    await send('Runtime.enable')
    await send('Page.enable')
    return { send, evaluate, waitFor, navigate, exceptions, consoleErrors, close }
  } catch (error) {
    await close()
    throw error
  }
}
