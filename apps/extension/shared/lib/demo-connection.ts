export function parseDemoConnection(hash: string) {
  const params = new URLSearchParams(hash.slice(1))
  const port = params.get('port')
  const nonce = params.get('nonce')
  const code = params.get('code')
  const deviceId = params.get('deviceId')
  if (!port || !/^\d{1,5}$/u.test(port) || Number(port) < 1 || Number(port) > 65535
    || !nonce || !/^[A-Za-z0-9_-]{32}$/u.test(nonce)) return null
  if (code && !deviceId && /^[A-Z0-9]{3}-[A-Z0-9]{3}$/u.test(code)) return { port, nonce, code }
  if (deviceId && !code && /^\d{1,19}$/u.test(deviceId)) return { port, nonce, deviceId }
  return null
}
