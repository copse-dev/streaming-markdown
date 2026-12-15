import assert from 'node:assert/strict'
import test from 'node:test'
import { fenceMarker, fenceCloses } from './target/package/dist/block-patterns.js'

const open = /^ {0,3}(?:(`{3,})([^\n`]*)|(~{3,})([^\n]*?))\s*$/
const close = /^ {0,3}(`{3,}|~{3,})\s*$/

test('Rust fence recognition preserves the original opener and closer behavior', (t) => {
  const tails = ['', ' ', '\t', '\r\n', '\v', '\f', '\u00a0', '\u2028', '\u2029',
    '\ufeff', '\u0085', '\u200b', 'lang', ' lang\r\n ', ' lang\ninfo',
    'x🧪', 'Š', '\ud800', '`info`', '~ info `', '\n\n', '\r\n~']
  let checks = 0
  for (const indent of ['', ' ', '  ', '   ', '    ', '\t', ' \t', '\u00a0']) {
    for (const run of ['`', '``', '```', '````', '~', '~~', '~~~', '~~~~', '~``~']) {
      for (const tail of tails) {
        const input = indent + run + tail
        const match = open.exec(input)
        const marker = match?.[1] ?? match?.[3]
        assert.deepEqual(fenceMarker(input), marker ? {
          marker, len: marker.length, info: (match[2] ?? match[4] ?? '').trim(),
        } : null, JSON.stringify(input))
        checks++
        const end = close.exec(input)?.[1]
        for (const candidate of ['```', '````', '~~~', '~~~~']) {
          assert.equal(fenceCloses(candidate, candidate.length, input),
            Boolean(end && end[0] === candidate[0] && end.length >= candidate.length),
            JSON.stringify([candidate, input]))
          checks++
        }
      }
    }
  }
  t.diagnostic(checks + ' opener and closer decisions')
})
