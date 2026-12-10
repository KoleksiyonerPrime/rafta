import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import PostCard from './PostCard'
import { onFeedChanged } from '../lib/events'
import { getPosts, type FeedMode, type FeedPost } from '../lib/feed'

const PAGE = 15

/** Aşağı kaydırdıkça yükleyen paylaşım listesi */
export default function PostList({ mode, target, empty }: { mode: FeedMode; target?: string; empty: React.ReactNode }) {
  const { t } = useTranslation()
  const [posts, setPosts] = useState<FeedPost[] | null>(null)
  const [done, setDone] = useState(false)
  const [loading, setLoading] = useState(false)
  const sentinel = useRef<HTMLDivElement>(null)

  const reload = useCallback(() => {
    setLoading(true)
    getPosts(mode, { target, lim: PAGE })
      .then((p) => { setPosts(p); setDone(p.length < PAGE) })
      .catch(() => setPosts([]))
      .finally(() => setLoading(false))
  }, [mode, target])

  useEffect(() => { setPosts(null); reload(); return onFeedChanged(reload) }, [reload])

  const more = useCallback(() => {
    if (!posts || done || loading) return
    setLoading(true)
    const last = posts[posts.length - 1]
    const opts = mode === 'explore' ? { off: posts.length, lim: PAGE } : { target, before: last?.created_at, lim: PAGE }
    getPosts(mode, opts)
      .then((p) => {
        setPosts((cur) => [...(cur ?? []), ...p.filter((x) => !cur?.some((c) => c.id === x.id))])
        setDone(p.length < PAGE)
      })
      .finally(() => setLoading(false))
  }, [posts, done, loading, mode, target])

  useEffect(() => {
    const el = sentinel.current
    if (!el) return
    const io = new IntersectionObserver((entries) => entries[0].isIntersecting && more(), { rootMargin: '600px' })
    io.observe(el)
    return () => io.disconnect()
  }, [more])

  if (posts === null) {
    return (
      <div className="flex flex-col gap-4">
        {[0, 1, 2].map((i) => <div key={i} className="skeleton h-36 rounded-[1.25rem]" />)}
      </div>
    )
  }
  if (posts.length === 0) return <>{empty}</>

  return (
    <div className="flex flex-col gap-4">
      {posts.map((p, i) => <div key={p.id} className="anim-rise" style={{ ['--i' as string]: i % 10 }}><PostCard post={p} /></div>)}
      <div ref={sentinel} className="py-4 text-center text-sm text-muted">
        {loading ? <Loader2 size={18} className="inline animate-spin" /> : done ? t('feed.end') : null}
      </div>
    </div>
  )
}
