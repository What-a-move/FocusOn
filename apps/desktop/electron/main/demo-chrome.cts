import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { promisify } from 'node:util'

const CHROME_CONNECT = 'chrome-extension://fbhlmioghblalhmcokcpoapjpnjccbde/demo-connect/index.html'
const chrome = promisify(execFile)

export async function connectDemoChrome(
  connection: { code: string } | { deviceId: string },
  open: (url: string) => Promise<unknown> = (url) => chrome('/usr/bin/open', ['-b', 'com.google.Chrome', url]),
  timeoutMs = 90_000,
): Promise<string | null> {
  const nonce = randomBytes(24).toString('base64url')
  let complete!: (id: string | null) => void
  const confirmed = new Promise<string | null>((resolve) => { complete = resolve })
  const server = createServer((request, response) => {
    const address = server.address()
    const callback = request.url?.match(/^\/focuson-demo\/([\w-]+)\/(\d{1,19})$/u)
    if (request.method !== 'GET' || !address || typeof address === 'string'
      || request.headers.host !== `127.0.0.1:${address.port}` || !callback || callback[1] !== nonce) {
      response.writeHead(404).end()
      return
    }
    response.writeHead(200, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    }).end('Chrome 연결을 확인했어요. FocusOn 앱으로 돌아가 주세요.')
    complete(callback[2])
  })
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    const address = server.address()
    if (!address || typeof address === 'string') return null
    const url = new URL(CHROME_CONNECT)
    url.hash = new URLSearchParams({ port: String(address.port), nonce, ...connection }).toString()
    timeout = setTimeout(() => complete(null), timeoutMs)
    await open(url.toString())
    return await confirmed
  } catch {
    return null
  } finally {
    clearTimeout(timeout)
    server.close()
    server.closeIdleConnections()
  }
}
