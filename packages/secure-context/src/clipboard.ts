/** Whether the Clipboard API is usable (secure context only). Guard read/write menu items with it. */
export function hasClipboard(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.clipboard
}

/** Copy `text` to the clipboard. Falls back to a hidden-textarea `execCommand('copy')` outside a
 *  secure context, so "copy" actions keep working on plain HTTP. */
export function copyText(text: string): void {
  if (hasClipboard()) {
    void navigator.clipboard.writeText(text)
    return
  }
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.focus()
  textarea.select()
  try {
    document.execCommand('copy')
  } finally {
    document.body.removeChild(textarea)
  }
}
