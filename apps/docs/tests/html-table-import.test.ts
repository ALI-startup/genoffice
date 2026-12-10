import { describe, expect, it } from 'vitest'
import { parseHtmlFragment } from '../src/renderer/ai/protocol'
import type { PmNode } from '../src/renderer/editor/convert'

const numIds = { bullet: '1', ordered: '2' }

function table(html: string): PmNode {
  const nodes = parseHtmlFragment(html, numIds)
  expect(nodes).toHaveLength(1)
  expect(nodes[0].type).toBe('docTable')
  return nodes[0]
}

/** [colspan, rowspan] of every rendered cell, row by row. */
function spans(node: PmNode): number[][][] {
  return (node.content ?? []).map((row) =>
    (row.content ?? []).map((cell) => [Number(cell.attrs?.colspan), Number(cell.attrs?.rowspan)]),
  )
}

function texts(node: PmNode): string[][] {
  return (node.content ?? []).map((row) =>
    (row.content ?? []).map((cell) =>
      (cell.content ?? [])
        .filter((n) => n.type === 'docParagraph')
        .map((p) => (p.content ?? []).map((t) => t.text ?? '').join(''))
        .join('|'),
    ),
  )
}

describe('html table import', () => {
  it('keeps colspan and rowspan instead of padding rows to the widest one', () => {
    const node = table(
      '<table>' +
        '<tr><td colspan="3">title</td></tr>' +
        '<tr><td rowspan="2">a</td><td>b</td><td>c</td></tr>' +
        '<tr><td>d</td><td>e</td></tr>' +
        '</table>',
    )
    expect(spans(node)).toEqual([
      [[3, 1]],
      [
        [1, 2],
        [1, 1],
        [1, 1],
      ],
      [
        [1, 1],
        [1, 1],
      ],
    ])
    expect(texts(node)).toEqual([['title'], ['a', 'b', 'c'], ['d', 'e']])
  })

  it('fills a short row up to the grid width', () => {
    const node = table('<table><tr><td>a</td><td>b</td><td>c</td></tr><tr><td>d</td></tr></table>')
    expect(spans(node)).toEqual([
      [
        [1, 1],
        [1, 1],
        [1, 1],
      ],
      [
        [1, 1],
        [2, 1],
      ],
    ])
  })

  it('reads the rows of a nested table into the cell, not into the outer table', () => {
    const node = table(
      '<table><tbody>' +
        '<tr><td>outer<p><span><table><tr><td>in1</td><td>in2</td></tr><tr><td>in3</td><td>in4</td></tr></table></span></p></td><td>right</td></tr>' +
        '</tbody></table>',
    )
    expect(node.content).toHaveLength(1)
    expect(texts(node)).toEqual([['outer', 'right']])
    const cell = node.content![0].content![0]
    const nested = (cell.content ?? []).filter((n) => n.type === 'docNestedTable')
    expect(nested).toHaveLength(1)
    const model = nested[0].attrs?.model as { rows: Array<Array<{ paras: string[] }>> }
    expect(model.rows.map((r) => r.map((c) => c.paras[0]))).toEqual([
      ['in1', 'in2'],
      ['in3', 'in4'],
    ])
  })

  it('takes column widths from a colgroup', () => {
    const node = table(
      '<table><colgroup><col style="width:100pt"><col style="width:50pt"></colgroup>' +
        '<thead><tr><th colspan="2">h</th></tr></thead><tbody><tr><td>a</td><td>b</td></tr></tbody></table>',
    )
    // 1pt = 20 twips, 15 twips = 1px
    const px = (pt: number) => Math.round((pt * 20) / 15)
    expect(node.attrs?.widthPx).toBe(px(100) + px(50))
    expect(node.content![0].content![0].attrs?.colwidth).toEqual([px(100), px(50)])
    expect(node.content![0].content![0].type).toBe('docTableHeader')
    expect(node.content![1].content![1].attrs?.colwidth).toEqual([px(50)])
  })

  it('lifts a table left inside a paragraph out as its own block', () => {
    const nodes = parseHtmlFragment(
      '<p>before<span><table><tr><td>a</td></tr></table></span></p>',
      numIds,
    )
    expect(nodes.map((n) => n.type)).toEqual(['docParagraph', 'docTable'])
    expect(nodes[0].content?.[0]?.text).toBe('before')
  })

  it('follows each table with an empty paragraph only when asked to', () => {
    const html =
      '<table><tr><td>a</td></tr></table><p></p><p><span><table><tr><td>b</td></tr></table></span></p><p>x</p>'
    const types = (nodes: PmNode[]) => nodes.map((n) => n.type)
    expect(types(parseHtmlFragment(html, numIds))).toEqual(['docTable', 'docTable', 'docParagraph'])
    const spaced = parseHtmlFragment(html, numIds, { paragraphAfterTables: true })
    expect(types(spaced)).toEqual([
      'docTable',
      'docParagraph',
      'docTable',
      'docParagraph',
      'docParagraph',
    ])
    expect(spaced[1].content).toBeUndefined()
  })

  it('ignores a colgroup that does not match the grid', () => {
    const node = table(
      '<table><colgroup><col style="width:100pt"></colgroup><tr><td>a</td><td>b</td></tr></table>',
    )
    expect(node.attrs?.widthPx).toBeNull()
  })
})
