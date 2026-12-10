/**
 * Markdown in and out. Both directions go through the restricted HTML fragment the
 * importer and the serializer already speak, so markdown is a converted format like
 * `.hwpx` rather than a second document model.
 */

import { marked } from 'marked'
import TurndownService from 'turndown'
// @ts-expect-error -- no types published for the GFM plugin
import { tables } from 'turndown-plugin-gfm'

const MARKDOWN_NAME = /\.(md|markdown)$/i

/** True for a name that has to be converted before the editor can read it. */
export function isMarkdownName(name: string): boolean {
  return MARKDOWN_NAME.test(name)
}

/** The `.docx` name a markdown file takes once imported, since a save encodes docx. */
export function docxNameForMarkdown(name: string): string {
  const stem = name.replace(/\.[^./\\]*$/, '')
  return `${stem || name}.docx`
}

export function markdownToHtml(text: string): string {
  return marked.parse(text, { async: false })
}

export function htmlToMarkdown(html: string): string {
  const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' })
  turndown.use(tables)
  // The serializer emits code blocks as a bare <pre>, which turndown's fenced rule
  // ignores -- without this a code block comes out as ordinary text.
  turndown.addRule('preBlocks', {
    filter: 'pre',
    replacement: (_content, node) => `\n\n\`\`\`\n${node.textContent ?? ''}\n\`\`\`\n\n`,
  })
  return turndown.turndown(html)
}
