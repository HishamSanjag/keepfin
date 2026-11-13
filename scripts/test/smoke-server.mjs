// Smoke test of a running Keepfin Server (a container in CI): health, first-run owner, sign-in, a request and the page.
// Usage: node scripts/test/smoke-server.mjs http://127.0.0.1:8420
const base = (process.argv[2] ?? 'http://127.0.0.1:8420').replace(/\/$/, '')
const origin = {Origin: base}
const setupCode = process.env.SMOKE_SETUP_CODE ?? 'smoke-setup-code'
let cookie = ''

function check(ok, message) {
  if (!ok) {
    console.error(`FAIL: ${message}`)
    process.exit(1)
  }
  console.log(`ok: ${message}`)
}

async function call(path, {method = 'GET', body, headers = {}} = {}) {
  const response = await fetch(base + path, {
    method,
    redirect: 'manual',
    headers: {...headers, ...(cookie ? {Cookie: cookie} : {}), ...(body ? {'Content-Type': 'application/json'} : {})},
    body: body ? JSON.stringify(body) : undefined,
  })
  const set = response.headers.get('set-cookie')
  if (set) cookie = set.split(';')[0]
  return response
}

// The container may still be starting: wait up to a minute for the health check.
let healthy = false
for (let i = 0; i < 60 && !healthy; i++) {
  healthy = await call('/healthz').then((r) => r.ok, () => false)
  if (!healthy) await new Promise((resolve) => setTimeout(resolve, 1000))
}
check(healthy, 'health check answers')
const hello = await (await call('/api/v1/hello')).json()
check(hello.product === 'Keepfin Server' && hello.setup === true, `hello reports version ${hello.version} and first run`)
check((await call('/api/v1/request', {method: 'POST', headers: origin, body: {request: {op: 'state'}}})).status === 401, 'requests need a sign-in')
check((await call('/api/v1/setup', {method: 'POST', body: {name: 'Owner', password: 'smoke-test-pass', code: setupCode}})).status === 403, 'a request without Origin is refused')
check((await call('/api/v1/setup', {method: 'POST', headers: origin, body: {name: 'Owner', password: 'smoke-test-pass', code: setupCode}})).ok, 'first run creates the owner')
check((await call('/api/v1/setup', {method: 'POST', headers: origin, body: {name: 'Other', password: 'smoke-test-pass', code: setupCode}})).status >= 400, 'setup runs only once')
const state = await call('/api/v1/request', {method: 'POST', headers: origin, body: {request: {op: 'state'}}})
const snapshot = (await state.json()).result
check(state.ok && Array.isArray(snapshot?.jobs), 'the owner gets the queue state')
check(snapshot.settings.library?.enabled !== false, 'the library is ready on first start')
const engine = (await (await call('/api/v1/request', {method: 'POST', headers: origin, body: {request: {op: 'engineState'}}})).json()).result
check(engine?.tools?.some((tool) => tool.name === 'ffmpeg' && tool.state === 'ready'), 'the media tools are present')
const page = await call('/')
const html = await page.text()
check(page.ok && html.includes('keepfin-server') && !!page.headers.get('content-security-policy'), 'the page is served with the server bridge and a CSP')
console.log('Keepfin Server smoke: passed')
