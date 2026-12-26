import { existsSync } from 'node:fs'
import { chromium } from 'playwright'

export async function launch() {
  const localChrome =
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ??
    [
      chromium.executablePath(),
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      '/usr/bin/chromium',
      '/usr/bin/google-chrome',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ].find((path) => existsSync(path))
  return chromium.launch({ executablePath: localChrome, headless: true })
}

export const appUrl = new URL('../dist/RowParcel.html', import.meta.url).href
