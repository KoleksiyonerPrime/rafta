import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Compass, Users } from 'lucide-react'
import PostComposer from '../components/PostComposer'
import PostList from '../components/PostList'
import WhoToFollow from '../components/WhoToFollow'

type Tab = 'following' | 'explore'

export default function FeedPage() {
  const { t } = useTranslation()
  const [tab, setTab] = useState<Tab>(() => {
    try { return (localStorage.getItem('feedTab') as Tab) || 'following' } catch { return 'following' }
  })
  const changeTab = (x: Tab) => { setTab(x); try { localStorage.setItem('feedTab', x) } catch { /* yok say */ } }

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
