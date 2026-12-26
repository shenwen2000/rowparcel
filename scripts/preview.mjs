import { launch, appUrl } from './browser.mjs'
import { mkdir } from 'node:fs/promises'
const browser = await launch()
await mkdir('.local', { recursive: true })
try {
  const page = await browser.newPage({ offline: true })
  page.on('pageerror', (e) => console.error(e))
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 400))
  })
  const sizes = [
    [1440, 960, 'en'],
    [1366, 768, 'zh'],
    [390, 844, 'zh'],
    [1280, 820, 'en'],
    [768, 960, 'en'],
  ]
  for (const [width, height, lang] of sizes) {
    await page.setViewportSize({ width, height })
    await page.goto(appUrl + '?size=' + width + '#' + lang)
    try {
      await page.locator('.matrix').waitFor({ timeout: 8500 })
    } catch (error) {
      console.error((await page.locator('body').innerText()).slice(0, 700))
      throw error
    }
    await page.evaluate(async () => {
      await document.fonts.ready
      const visible = [...document.images].filter(
        (i) => i.offsetWidth && i.getBoundingClientRect().top < innerHeight,
      )
      await Promise.allSettled(visible.map((i) => i.decode()))
    })
    await page.screenshot({ path: '.local/' + width + '.png', animations: 'disabled' })
    console.log(
      width,
      await page.locator('.stat-number').allTextContents(),
      await page.locator('.board').evaluate((b) => [b.clientWidth, b.scrollWidth]),
    )
  }
} finally {
  await browser.close()
}
