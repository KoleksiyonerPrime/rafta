import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Compass, Sparkles, Users, X } from 'lucide-react'
import PostComposer from '../components/PostComposer'
import PostList from '../components/PostList'
import WhoToFollow from '../components/WhoToFollow'
import YearReviewStory from '../components/YearReview'
import { seasonalReviewYear } from '../lib/yearReview'
import { useAuth } from '../lib/auth'

type Tab = 'following' | 'explore'

export default function FeedPage() {
  const { t } = useTranslation()
  const [tab, setTab] = useState<Tab>(() => {
    try { return (localStorage.getItem('feedTab') as Tab) || 'following' } catch { return 'following' }
  })
  const changeTab = (x: Tab) => { setTab(x); try { localStorage.setItem('feedTab', x) } catch { /* yok say */ } }
  const { profile } = useAuth()
  const reviewYear = seasonalReviewYear()
  const dismissKey = `wrappedDismissed-${reviewYear}`
  const [bannerHidden, setBannerHidden] = useState(() => {
    try { return localStorage.getItem(dismissKey) === '1' } catch { return false }
  })
  const [reviewOpen, setReviewOpen] = useState(false)
  const hideBanner = () => { setBannerHidden(true); try { localStorage.setItem(dismissKey, '1') } catch { /* yok say */ } }

  return (
    <div className="mx-auto flex max-w-6xl gap-8 p-8">
      <div className="min-w-0 max-w-2xl flex-1">
        <div className="mb-5 flex gap-1 rounded-xl bg-panel p-1">
          {(['following', 'explore'] as const).map((x) => (
            <button key={x} onClick={() => changeTab(x)}
              className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-sm transition ${tab === x ? 'bg-panel-2 text-text' : 'text-muted hover:text-text'}`}>
              {x === 'following' ? <Users size={15} /> : <Compass size={15} />}{t(`feed.${x}`)}
            </button>
          ))}
        </div>
        {reviewYear && profile && !bannerHidden && (
          <div className="relative mb-5 overflow-hidden rounded-2xl bg-gradient-to-r from-accent to-accent-2 p-5 text-white shadow-lg shadow-accent/20">
            <button onClick={hideBanner} className="absolute right-3 top-3 rounded-md p-1 text-white/70 hover:bg-white/10 hover:text-white"><X size={15} /></button>
            <div className="flex items-center gap-4">
              <div className="text-4xl font-extrabold tabular-nums">{reviewYear}</div>
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{t('wrapped.bannerTitle', { year: reviewYear })}</div>
                <div className="text-sm text-white/80">{t('wrapped.bannerBody')}</div>
              </div>
              <button className="mr-6 flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-sm font-semibold text-black shadow transition hover:scale-105"
                onClick={() => setReviewOpen(true)}>
                <Sparkles size={15} />{t('wrapped.open')}
              </button>
            </div>
          </div>
        )}
        {reviewOpen && profile && reviewYear && (
          <YearReviewStory userId={profile.id} name={profile.display_name ?? profile.username} username={profile.username}
            year={reviewYear} onClose={() => setReviewOpen(false)} />
        )}
        <div className="mb-5"><PostComposer /></div>
        <PostList
          key={tab}
          mode={tab}
          empty={
            <div className="card py-12 text-center">
              <p className="font-medium">{tab === 'following' ? t('feed.empty') : t('feed.exploreEmpty')}</p>
              {tab === 'following' && (
                <>
                  <p className="mt-1 text-sm text-muted">{t('feed.emptyHint')}</p>
                  <button className="btn btn-ghost mt-4" onClick={() => changeTab('explore')}><Compass size={15} />{t('feed.explore')}</button>
                </>
              )}
            </div>
          }
        />
      </div>
      <aside className="hidden w-80 shrink-0 xl:block">
        <div className="sticky top-8"><WhoToFollow /></div>
      </aside>
    </div>
  )
}
