import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft } from 'lucide-react'
import PostCard from '../components/PostCard'
import { getPosts, type FeedPost } from '../lib/feed'

export default function PostPage() {
  const { t } = useTranslation()
  const { id } = useParams()
  const navigate = useNavigate()
  const [post, setPost] = useState<FeedPost | null | undefined>(undefined)

  useEffect(() => {
    setPost(undefined)
    getPosts('post', { target: id }).then((p) => setPost(p[0] ?? null)).catch(() => setPost(null))
  }, [id])

  return (
    <div className="mx-auto max-w-2xl p-8">
      <button onClick={() => navigate(-1)} className="mb-4 flex items-center gap-2 text-sm text-muted hover:text-text"><ArrowLeft size={16} />{t('feed.back')}</button>
      {post === undefined ? <div className="card h-40 animate-pulse" />
        : post === null ? <div className="card text-muted">{t('feed.postNotFound')}</div>
        : <PostCard key={post.id} post={post} defaultOpenComments />}
    </div>
  )
}
