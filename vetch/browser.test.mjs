import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { findChromium, ttCspMeta } from '../tests/tt-browser-harness.ts'
import { heldOutStreams, streams } from './fixtures.mjs'

test('real Chromium compares both built renderers under Trusted Types', async (t) => {
  const executablePath = findChromium()
  assert.ok(executablePath, 'Set CHROMIUM_BIN to run this gate')
  const result = await build({
    stdin: {
      contents: `
        import * as oldApi from '@copse/streaming-markdown'
        import * as newApi from './vetch/target/package/dist/index.js'
        import { dompurifyBackend } from '@copse/streaming-markdown/sanitizers/dompurify'
        import { checkFrames } from './vetch/fixtures.mjs'
        // Both bundled copies share the page. CSP admits each policy name once.
        const policy = trustedTypes.createPolicy('streaming-markdown', { createHTML: clean => clean })
        window.compare = frames => checkFrames(
          { ...oldApi, dompurifyBackend }, { ...newApi, dompurifyBackend }, frames, policy
        )
      `,
      resolveDir: process.cwd(),
    },
    bundle: true,
    minify: true,
    write: false,
    platform: 'browser',
  })
  const browser = await chromium.launch({ executablePath })
  try {
    const page = await browser.newPage()
    const policy = ttCspMeta('streaming-markdown dompurify mermaid-svg')
    await page.setContent(
      '<!doctype html><head>' +
        policy +
        '</head><body><script>' +
        result.outputFiles[0].text +
        '</script></body>',
    )
    const cases = [...streams(), ...heldOutStreams()]
    const count = await page.evaluate((frames) => window.compare(frames), cases)
    assert.equal(count, cases.flat().length + 4 * cases.length)
    t.diagnostic(count + ' Chromium updates')
  } finally {
    await browser.close()
  }
})
