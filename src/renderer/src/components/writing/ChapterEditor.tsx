import { forwardRef, useEffect, useImperativeHandle, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import ProseEditor, { countWords, SaveBadge, useAutosave } from './ProseEditor'
import { readingMinutes, saveChapter, type Chapter } from '../../lib/writing'

export interface ChapterEditorHandle { flush: () => Promise<void> }

/** Bir bölümün (ya da hikâyenin) metni: otomatik kaydedilir */
const ChapterEditor = forwardRef<ChapterEditorHandle, {
  chapter: Chapter
  showTitle?: boolean
  poem?: boolean
  onWords?: (n: number) => void
}>(function ChapterEditor({ chapter, showTitle = false, poem = false, onWords }, ref) {
  const { t } = useTranslation()
  const [title, setTitle] = useState(chapter.title)
  const [body, setBody] = useState(chapter.body)
  const draft = useMemo(() => ({ title, body }), [title, body])
  const [state, flush] = useAutosave(draft, (d) => saveChapter(chapter.id, d))
  useImperativeHandle(ref, () => ({ flush }), [flush])
  const words = countWords(body)
  useEffect(() => { onWords?.(words) }, [words, onWords])

  return (
    <div>
      {showTitle && (
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder={t('writing.chapterTitlePlaceholder')}
          className="font-display mb-6 w-full bg-transparent text-3xl font-semibold tracking-tight outline-none placeholder:text-muted/40" />
      )}
      <ProseEditor value={body} onChange={setBody} onSave={flush} poem={poem} />
      <div className="sticky bottom-0 -mx-2 mt-6 flex items-center gap-4 rounded-full border border-line/60 bg-panel/90 px-4 py-2 text-xs text-muted backdrop-blur">
        <span>{t('writing.wordCount', { count: words })}</span>
        <span>{t('writing.minutes', { count: readingMinutes(words) })}</span>
        <span className="ml-auto"><SaveBadge state={state} /></span>
      </div>
    </div>
  )
})

export default ChapterEditor
