import type { Editor } from '@tiptap/core'
import { useEffect, useState } from 'react'
import { useI18n } from '../i18n/locale'

export interface SelectionActionPayload {
  action: 'assistant' | 'template' | 'feedback'
  text: string
  /** A free-form instruction typed into the menu, when the user gave one. */
  instruction?: string
  rect: { left: number; top: number; width: number; height: number }
  range: { from: number; to: number }
}

/** The old SamuGen editor's bot mark, kept identical so the menu reads the same. */
const IconAiBot = () => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M12 6V2H8" />
    <path d="m8 18-4 4V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2Z" />
    <path d="M2 12h2" />
    <path d="M9 11v2" />
    <path d="M15 11v2" />
    <path d="M20 12h2" />
  </svg>
)

const IconFileText = () => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
    <path d="M14 2v4a2 2 0 0 0 2 2h4" />
    <path d="M10 9H8" />
    <path d="M16 13H8" />
    <path d="M16 17H8" />
  </svg>
)

const IconShieldCheck = () => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
    <path d="m9 12 2 2 4-4" />
  </svg>
)

const IconArrowUp = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="m5 12 7-7 7 7" />
    <path d="M12 19V5" />
  </svg>
)

/**
 * SamuGen: the floating menu over a text selection — an instruction input plus
 * AI assistant / template / feedback, laid out like the old in-app editor's
 * generative menu. It only picks the action; the host runs the generation and
 * applies the result back through `host:apply_at_selection`, so the menu is
 * rendered only when there is a host to hand the action to.
 */
export function SelectionAiMenu({
  editor,
  onAction,
  firedKey,
  onFired,
}: {
  editor: Editor
  onAction: (payload: SelectionActionPayload) => void
  /**
   * The selection key an action was fired on, held by the host App so its
   * back button (`host:reopen_selection_menu`) can clear it. While it matches
   * the current selection the menu stays hidden.
   */
  firedKey: string | null
  onFired: (key: string) => void
}) {
  const { t } = useI18n()
  const [instruction, setInstruction] = useState('')
  // Hidden while the mouse is down, so it does not chase a drag in progress.
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    const down = (e: PointerEvent) => {
      // A press on the menu itself must not hide it — the click has yet to land.
      if (e.target instanceof Element && e.target.closest('.sel-ai-menu')) return
      setDragging(true)
    }
    const up = () => setDragging(false)
    document.addEventListener('pointerdown', down)
    document.addEventListener('pointerup', up)
    return () => {
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('pointerup', up)
    }
  }, [])

  const { from, to } = editor.state.selection
  const selectionKey = `${from}:${to}`
  if (dragging || !editor.isEditable || from === to || firedKey === selectionKey) return null
  const text = editor.state.doc.textBetween(from, to, '\n').trim()
  if (text === '') return null

  let anchor: { left: number; top: number }
  let rect: SelectionActionPayload['rect']
  try {
    const start = editor.view.coordsAtPos(from)
    const end = editor.view.coordsAtPos(to)
    anchor = { left: start.left, top: start.top }
    rect = {
      left: Math.min(start.left, end.left),
      top: Math.min(start.top, end.top),
      width: Math.abs(end.right - start.left),
      height: Math.abs(end.bottom - start.top),
    }
  } catch {
    // Positions can be momentarily unresolvable mid-edit; skip this render.
    return null
  }

  const fire = (action: SelectionActionPayload['action'], typed?: string) => {
    onFired(selectionKey)
    setInstruction('')
    onAction({
      action,
      text,
      ...(typed !== undefined && typed !== '' ? { instruction: typed } : {}),
      rect,
      range: { from, to },
    })
  }

  const send = () => {
    if (instruction.trim() !== '') fire('assistant', instruction.trim())
  }

  // Above the selection when it clears the ribbon, else flipped below it — the
  // old menu's tippy placement did the same.
  const MENU_HEIGHT = 118
  const ribbonBottom = document.querySelector('.ribbon')?.getBoundingClientRect().bottom ?? 0
  const top =
    anchor.top - MENU_HEIGHT >= ribbonBottom + 4
      ? anchor.top - MENU_HEIGHT
      : rect.top + rect.height + 8

  return (
    <div
      className="sel-ai-menu"
      style={{ left: anchor.left, top }}
      // Keep the editor selection: a press on the menu chrome must not steal
      // focus — except into the input, which needs it to be typed in.
      onMouseDown={(e) => {
        if (!(e.target instanceof HTMLInputElement)) e.preventDefault()
      }}
    >
      <div className="sel-ai-input-row">
        <input
          className="sel-ai-input"
          value={instruction}
          placeholder={t('selInstructionPlaceholder')}
          onChange={(e) => setInstruction(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') send()
          }}
        />
        <button type="button" className="sel-ai-send" onClick={send}>
          <IconArrowUp />
        </button>
      </div>
      <div className="sel-ai-buttons">
        <button type="button" className="sel-ai-item" onClick={() => fire('assistant')}>
          <IconAiBot />
          <span>{t('selAiAssistant')}</span>
        </button>
        <button type="button" className="sel-ai-item" onClick={() => fire('template')}>
          <IconFileText />
          <span>{t('selTemplate')}</span>
        </button>
        <button
          type="button"
          className="sel-ai-item sel-ai-item-red"
          onClick={() => fire('feedback')}
        >
          <IconShieldCheck />
          <span>{t('selFeedback')}</span>
        </button>
      </div>
    </div>
  )
}
