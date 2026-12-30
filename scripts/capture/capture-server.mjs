// The first start of a Keepfin Server for the website: creating the owner, where files go, and the first Home. A real server in
// temporary folders; only the shown path and disk size are examples. After npm run server:build:
//   node scripts/capture/capture-server.mjs <folder>
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {chromium} from '@playwright/test'

const out = path.resolve(process.argv[2] ?? 'build/server-shots')
fs.mkdirSync(out, {recursive: true})
const PORT = 8437
const url = `http://127.0.0.1:${PORT}`
const CODE = 'eqsp6vk6'
const GB = 1024 ** 3
const browser = await chromium.launch()

for (const theme of ['dark', 'light']) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'keepfin-shots-'))
  const env = {...process.env, KEEPFIN_CONFIG: path.join(home, 'config'), KEEPFIN_MEDIA: path.join(home, 'media'), KEEPFIN_SETUP_CODE: CODE, PORT: String(PORT), NO_COLOR: '1'}
  for (const dir of [env.KEEPFIN_CONFIG, env.KEEPFIN_MEDIA]) fs.mkdirSync(dir)
  const server = spawn(process.execPath, ['build/server/server.js'], {env, stdio: 'ignore'})
  try {
    for (let i = 0; i < 60 && !(await fetch(`${url}/healthz`).then((r) => r.ok, () => false)); i++) await new Promise((next) => setTimeout(next, 500))
    const page = await browser.newPage({viewport: {width: 960, height: 600}, deviceScaleFactor: 1.5, colorScheme: theme})
    await page.addInitScript(() => (Date.prototype.getHours = () => 19))
    await page.route('**/api/v1/server/storage', async (route) => {
      const real = await (await route.fetch()).json()
      await route.fulfill({json: {...real, media: {...real.media, where: '/srv/keepfin/media', mounted: true}, freeBytes: 908 * GB, totalBytes: 1024 * GB}})
    })
    const shot = async (name) => {
      await page.waitForTimeout(900)
      await page.screenshot({path: path.join(out, `desktop-server-${name}-${theme}.png`)})
    }
    await page.goto(url)
    await page.locator('input[name=name]').fill('Alex')
    await page.locator('input[name=password]').fill('a-long-password')
    await page.locator('input[name=code]').fill(CODE)
    await shot('setup')
    await page.getByRole('button', {name: 'Create owner'}).click()
    const welcome = page.getByRole('dialog', {name: 'Welcome to Keepfin Server'})
    await welcome.getByRole('button', {name: 'Next'}).click()
    await welcome.getByText('Everything goes into one folder').waitFor()
    await shot('folder')
    await page.setViewportSize({width: 1440, height: 900})
    await welcome.getByRole('button', {name: 'Start using Keepfin'}).click()
    await page.getByText('Get started').first().waitFor()
    await shot('start')
    await page.close()
  } finally {
    const ended = new Promise((done) => server.once('exit', done))
    server.kill()
    await ended
    fs.rmSync(home, {recursive: true, force: true, maxRetries: 5, retryDelay: 300})
  }
}
await browser.close()
console.log('server pictures written to', out)
