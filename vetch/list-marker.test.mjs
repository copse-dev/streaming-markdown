import assert from 'node:assert/strict'
import test from 'node:test'
import * as baseline from '../dist/block-tokenizer.js'
import * as port from './target/package/dist/block-tokenizer.js'

const ordered = /^ {0,3}(\d{1,9})([.)])(?:[ \t]|$)/
const unordered = /^ {0,3}[-*+](?:[ \t]|$)/
const emptyMarker = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/

test('list marker classification agrees with the original grammar', (t) => {
  let cases = 0
  function check(line) {
    const match = ordered.exec(line)
    const bullet = unordered.test(line)
    const start = emptyMarker.exec(line)
    const expected = [match ? Number(match[1]) : null, match?.[2] ?? null, bullet,
      bullet || match !== null, start !== null && line.slice(start[0].length).trim() === '']
    for (const api of [baseline, port]) {
      assert.deepEqual([
        api.parseOrderedListMarker(line), api.orderedListMarkerDelimiter(line),
        api.isUnorderedListItemLine(line), api.isListItemLine(line), api.isEmptyListItemLine(line),
      ], expected, JSON.stringify(line))
    }
    cases++
  }

  for (const indent of ['', ' ', '  ', '   ', '    ', '\t', ' \t', '\ufeff', '\u00a0']) {
    for (const marker of ['-', '+', '*', '#', '', '0', '1', '12', '0001', '001234567',
      '999999999', '9999999999', '١', '１', '1١', '12.3', '12345678901234567890']) {
      for (const delim of ['', '.', ')', ',', ':', '-']) {
        for (const tail of ['', ' ', '\t', ' a', ' \u00a0', '\n', '\r', '\r\n', '\u2028', '\u00a0',
          '\ud800', '😀', '       tail', '\t\t']) check(indent + marker + delim + tail)
      }
    }
  }
  check('1. ' + 'x'.repeat(65537))
  check('   999999999)\t' + ' '.repeat(65537))
  t.diagnostic(cases + ' marker comparisons per build')
})

test('streaming list ambiguities and marker changes preserve offset and status', () => {
  for (const doc of [
    'x\n1. first\n2. second\n3) different\n  out',
    'x\n2. cannot interrupt\n\n000000001. after\n\n1) next',
    '   999999999)\titem\n  9999999999) rejected\n\n- - -\n- actual',
    '> - item\n> + mark\n> ** not a bullet\n> 0. zero\n',
    '-\u00a0not a bullet\n- \u00a0\n- empty then content\n1. 😀\n1. \ud800',
  ]) {
    for (let i = 0; i <= doc.length; i++) {
      const s = doc.slice(0, i)
      assert.deepEqual(port.tokenizeBlocks(s), baseline.tokenizeBlocks(s), JSON.stringify(s))
    }
  }
})

test('repeated valid prefixes never misclassify a different separator or EOF', () => {
  const lines = ['  0001. a', '  0001. b', '  0001.', '  0001.x', '  0001.\u00a0',
    '  0001.\t', '  0001. k', '  0001)', '  0001)x', '  0001. z']
  assert.deepEqual(lines.map(port.parseOrderedListMarker), [1, 1, 1, null, null, 1, 1, 1, null, 1])
  assert.deepEqual(lines.map(port.isEmptyListItemLine),
    [false, false, true, false, false, true, false, true, false, false])
})
