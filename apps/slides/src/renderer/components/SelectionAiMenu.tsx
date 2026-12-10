import { useEffect, useState } from 'react'
import { useI18n } from '../i18n/locale'

export interface SelectionActionPayload {
  action: 'assistant' | 'template' | 'feedback'
  text: string
  /** A free-form instruction typed into the menu, when the user gave one. */
  instruction?: string
  rect: { left: number; top: number; width: number; height: number }
}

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

interface Snapshot {
  text: string
  rect: SelectionActionPayload['rect']
}

/** The browser selection, when it is a non-empty range inside the text edit overlay. */
function readEditSelection(): Snapshot | null {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null
  const node = sel.anchorNode
  const el = node instanceof Element ? node : node?.parentElement
  if (!el?.closest('[contenteditable="true"]')) return null
  const text = sel.toString().trim()
  if (text === '') return null
  const r = sel.getRangeAt(0).getBoundingClientRect()
  return { text, rect: { left: r.left, top: r.top, width: r.width, height: r.height } }
}

/**
 * SamuGen: the floating menu over a text selection while a text box is being edited —
 * the same menu as the docs app. It only picks the action; the host runs the generation
 * and applies the result back through `host:apply_at_selection`.
 */
export function SelectionAiMenu({
  onAction,
  firedKey,
  onFired,
}: {
  onAction: (payload: SelectionActionPayload) => void
  /** The selection an action was fired on; the menu stays hidden while it is still selected. */
  firedKey: string | null
  onFired: (key: string) => void
}) {
  const { t } = useI18n()
  const [instruction, setInstruction] = useState('')
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  // Hidden while the mouse is down, so it does not chase a drag in progress.
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    const onChange = () => {
      // Typing into the menu's input moves the browser selection there; keep the snapshot.
      if (document.activeElement?.closest('.sel-ai-menu')) return
      setSnapshot(readEditSelection())
    }
    const down = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest('.sel-ai-menu')) return
      setDragging(true)
    }
    const up = () => setDragging(false)
    document.addEventListener('selectionchange', onChange)
    document.addEventListener('pointerdown', down)
    document.addEventListener('pointerup', up)
    onChange()
    return () => {
      document.removeEventListener('selectionchange', onChange)
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('pointerup', up)
    }
  }, [])

  if (dragging || !snapshot || firedKey === snapshot.text) return null
  const { text, rect } = snapshot

  const fire = (action: SelectionActionPayload['action'], typed?: string) => {
    onFired(text)
    setInstruction('')
    onAction({
      action,
      text,
      ...(typed !== undefined && typed !== '' ? { instruction: typed } : {}),
      rect,
    })
  }

  const send = () => {
    if (instruction.trim() !== '') fire('assistant', instruction.trim())
  }

  // Above the selection when it clears the ribbon, else flipped below it.
  const MENU_HEIGHT = 118
  const ribbonBottom = document.querySelector('.ribbon')?.getBoundingClientRect().bottom ?? 0
  const top =
    rect.top - MENU_HEIGHT >= ribbonBottom + 4 ? rect.top - MENU_HEIGHT : rect.top + rect.height + 8

  return (
    <div
      className="sel-ai-menu"
      // The edit overlay commits on any press outside itself; this one keeps the edit alive.
      data-keep-edit
      style={{ left: rect.left, top }}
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
