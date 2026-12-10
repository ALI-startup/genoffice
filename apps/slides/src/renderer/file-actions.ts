/** File actions extracted from App.tsx: save / save-as, image & PDF export, and printing. */
import { slidesPrint } from './platform'
import type { RenderSlide } from '@samugen/pptx-render'
import type { ActionCtx } from './action-context'
import { renderSlidesToPngBase64 } from './export-render'
import { t } from './i18n/locale'
import { slidesDoc, slidesFile, slidesWindow } from './platform'
import { slidesPlatform } from './platform'

/**
 * If a text box/table is still being edited on ⌘S/close-save, blur first so the
 * overlay commits (blur→commitEdit), and save only after the commit lands —
 * otherwise we save pre-edit content and get a dirty-close prompt again.
 */
export async function flushActiveEdit(ctx: ActionCtx): Promise<void> {
  const active = document.activeElement as HTMLElement | null
  if (!active?.isContentEditable) return
  active.blur()
  for (let i = 0; i < 40 && ctx.editingActiveRef.current; i++) {
    await new Promise((r) => setTimeout(r, 50))
  }
}

/**
 * After save, the main process reopens the file with all-new element ids: swap
 * the render tree, mapping selection/edit state to new ids by per-page node ordinal.
 */
export function adoptSavedSlides(ctx: ActionCtx, next: RenderSlide[]): void {
  const remap = (id: string) => {
    const i = ctx.slides[ctx.current]?.nodes.findIndex((n) => n.sourceId === id) ?? -1
    return next[ctx.current]?.nodes[i]?.sourceId ?? null
  }
  ctx.setSelectedIds((ids) => ids.map(remap).filter((x): x is string => x !== null))
  ctx.setEnteredGroupId(null) // Group children ids can't be mapped by top-level ordinal; exit in-group editing after save
  ctx.setEditing((e) => (e && remap(e.sourceId) ? { sourceId: remap(e.sourceId)! } : e))
  ctx.setEditingCell((c) => (c && remap(c.sourceId) ? { ...c, sourceId: remap(c.sourceId)! } : c))
  ctx.setSlides(next)
}

export async function save(ctx: ActionCtx, auto = false): Promise<boolean> {
  await flushActiveEdit(ctx)
  await ctx.flushNotes()
  const r = await slidesFile().save(auto)
  if (r.ok) {
    if (r.slides) adoptSavedSlides(ctx, r.slides)
    if (r.path) ctx.setPath(r.path)
    ctx.setDirty(false)
    ctx.setStatus(t('appStatusSaved', { name: r.name ?? '' }))
  } else ctx.setStatus(t('appStatusSaveFailed', { error: r.error ?? t('appErrorCanceled') }))
  return r.ok
}

export async function saveAs(ctx: ActionCtx): Promise<void> {
  await flushActiveEdit(ctx)
  await ctx.flushNotes()
  // The name the host last reported, never derived from `ctx.path`: on a browser host that is
  // an opaque store key.
  const name = ctx.name || 'presentation.pptx'
  const r = await slidesFile().saveAs(name)
  if (r.ok) {
    if (r.slides) adoptSavedSlides(ctx, r.slides)
    ctx.setPath(r.path ?? ctx.path)
    ctx.setDirty(false)
    ctx.setStatus(t('appStatusSavedAs', { name: r.name ?? '' }))
  }
}

/** Export base name: file name without the .pptx extension */
export function exportBaseName(ctx: ActionCtx): string {
  return (ctx.name || t('appUntitledPresentation')).replace(/\.pptx$/i, '')
}

/** Export as images: each page (skipping hidden ones) rendered offscreen to 2x PNG, written to disk by the main process */
export async function exportImages(ctx: ActionCtx): Promise<void> {
  const visible = ctx.slides.filter((s) => !s.hidden)
  if (visible.length === 0) {
    ctx.setStatus(t('appExportNoSlides'))
    return
  }
  // Null on a host that cannot render outside the renderer; the command is not offered
  // there, so this is the type's guard rather than a silent no-op.
  const port = slidesPlatform().pdfExport
  if (!port) return
  const dir = await port.pickExportDir()
  if (!dir) return
  ctx.setStatus(t('appExportImagesProgress', { count: visible.length }))
  try {
    const pngs = await renderSlidesToPngBase64(visible, ctx.images)
    const r = await port.exportImages({
      dir,
      baseName: exportBaseName(ctx),
      pngsBase64: pngs,
    })
    ctx.setStatus(
      r.ok
        ? t('appExportImagesDone', { count: r.paths?.length ?? 0, dir })
        : t('appExportImagesFailed', { error: r.error ?? t('appUnknownError') }),
    )
  } catch (err) {
    ctx.setStatus(t('appExportImagesFailed', { error: String(err) }))
  }
}

/** Export as PDF: each page (skipping hidden ones) rendered offscreen to 2x PNG; main process printToPDF in a hidden window */
export async function exportPdf(ctx: ActionCtx): Promise<void> {
  const visible = ctx.slides.filter((s) => !s.hidden)
  if (visible.length === 0) {
    ctx.setStatus(t('appExportNoSlides'))
    return
  }
  const port = slidesPlatform().pdfExport
  if (!port) {
    // No PDF pipeline here (a browser): a host that embeds this page may have one.
    await flushActiveEdit(ctx)
    slidesWindow().requestHostAction?.('export-pdf')
    return
  }
  const target = await port.pickExportPdfPath(`${exportBaseName(ctx)}.pdf`)
  if (!target) return
  ctx.setStatus(t('appExportPdfProgress'))
  try {
    const pngs = await renderSlidesToPngBase64(visible, ctx.images)
    const r = await port.exportPdf({
      filePath: target,
      pngsBase64: pngs,
      widthPx: visible[0].widthPx,
      heightPx: visible[0].heightPx,
    })
    ctx.setStatus(
      r.ok
        ? t('appExportPdfDone', { path: r.path ?? '' })
        : t('appExportPdfFailed', { error: r.error ?? t('appUnknownError') }),
    )
  } catch (err) {
    ctx.setStatus(t('appExportPdfFailed', { error: String(err) }))
  }
}

/** Print: after picking a layout (full page/handout/notes), reuse the PDF offscreen rendering pipeline through the system print dialog */
export async function printSlides(
  ctx: ActionCtx,
  layout: 'full' | 'handout2' | 'handout3' | 'handout6' | 'notes',
): Promise<void> {
  const visible = ctx.slides.filter((s) => !s.hidden)
  if (visible.length === 0) {
    ctx.setStatus(t('appExportNoSlides'))
    return
  }
  ctx.setStatus(t('appPrintProgress'))
  try {
    const pngs = await renderSlidesToPngBase64(visible, ctx.images)
    // The notes layout must take notes text by visible page (hidden pages filtered; indexes must map back to original pages)
    const notes =
      layout === 'notes'
        ? await Promise.all(
            ctx.slides.flatMap((sl, i) => (sl.hidden ? [] : [slidesDoc().getNotes(i)])),
          )
        : undefined
    const r = await slidesPrint().printSlides({
      pngsBase64: pngs,
      widthPx: visible[0].widthPx,
      heightPx: visible[0].heightPx,
      layout,
      ...(notes ? { notes } : {}),
    })
    ctx.setStatus(r.ok ? '' : t('appPrintFailed', { error: r.error ?? t('appUnknownError') }))
  } catch (err) {
    ctx.setStatus(t('appPrintFailed', { error: String(err) }))
  }
}
