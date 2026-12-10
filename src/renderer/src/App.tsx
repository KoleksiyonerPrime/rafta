import { lazy, useEffect } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import Layout from './components/Layout'
import AuthPage from './pages/AuthPage'
import Onboarding from './pages/Onboarding'
import RecoveryPage from './pages/RecoveryPage'
import LibraryPage from './pages/LibraryPage'
import FeedPage from './pages/FeedPage'
import ChatPage from './pages/ChatPage'
import { configProblem, isSupabaseConfigured } from './lib/supabase'
import { AuthProvider, useAuth } from './lib/auth'
import { APP_NAME } from './config'
import UpdateGate from './components/UpdateGate'

// Sık açılmayan sayfalar ayrı parçalarda: açılış hızlanır, boşta arka planda önceden yüklenir
const ProfilePage = lazy(() => import('./pages/ProfilePage'))
const DiscoverPage = lazy(() => import('./pages/DiscoverPage'))
const ClubsPage = lazy(() => import('./pages/ClubsPage'))
const ClubPage = lazy(() => import('./pages/ClubPage'))
const ChallengesPage = lazy(() => import('./pages/ChallengesPage'))
const LoansPage = lazy(() => import('./pages/LoansPage'))
const PostPage = lazy(() => import('./pages/PostPage'))
const ShopPage = lazy(() => import('./pages/ShopPage'))
const SettingsPage = lazy(() => import('./pages/SettingsPage'))
const StoriesPage = lazy(() => import('./pages/StoriesPage'))
const WriteDeskPage = lazy(() => import('./pages/WriteDeskPage'))
const WritingStudioPage = lazy(() => import('./pages/WritingStudioPage'))
const ReadPage = lazy(() => import('./pages/ReadPage'))
const AdminReportsPage = lazy(() => import('./pages/AdminReportsPage'))
const PREFETCH = [() => import('./pages/ProfilePage'), () => import('./pages/DiscoverPage'), () => import('./pages/ClubsPage'), () => import('./pages/ClubPage'), () => import('./pages/ChallengesPage'), () => import('./pages/LoansPage'), () => import('./pages/PostPage'), () => import('./pages/ShopPage'), () => import('./pages/SettingsPage'), () => import('./pages/StoriesPage'), () => import('./pages/WriteDeskPage'), () => import('./pages/WritingStudioPage'), () => import('./pages/ReadPage'), () => import('./pages/AdminReportsPage')]

function Gate() {
  const { t } = useTranslation()
  const { session, profile, loading, recovery } = useAuth()

  if (loading) {
    return (
      <div className="grid h-full place-items-center">
        <div className="animate-pulse bg-gradient-to-r from-accent to-accent-2 bg-clip-text text-2xl font-bold text-transparent">{APP_NAME}</div>
      </div>
    )
  }
  if (recovery) return <RecoveryPage />
  if (!session) return <AuthPage />
  if (!profile) return <div className="p-10 text-muted">{t('errors.generic')}</div>
  if (!profile.onboarded) return <Onboarding />

  // HashRouter: Electron'da file:// üzerinden sorunsuz çalışır
  return (
    <>
    <Prefetch />
    <HashRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Navigate to="/feed" replace />} />
          <Route path="feed" element={<FeedPage />} />
          <Route path="post/:id" element={<PostPage />} />
          <Route path="library" element={<LibraryPage />} />
          <Route path="library/:list" element={<LibraryPage />} />
          <Route path="discover" element={<DiscoverPage />} />
          <Route path="clubs" element={<ClubsPage />} />
          <Route path="clubs/:id" element={<ClubPage />} />
          <Route path="challenges" element={<ChallengesPage />} />
          <Route path="challenges/:id" element={<ChallengesPage />} />
          <Route path="loans" element={<LoansPage />} />
          <Route path="stories" element={<StoriesPage />} />
          <Route path="write" element={<WriteDeskPage />} />
          <Route path="write/:id" element={<WritingStudioPage />} />
          <Route path="write/:id/:chapterId" element={<WritingStudioPage />} />
          <Route path="read/:id" element={<ReadPage />} />
          <Route path="read/:id/:chapterId" element={<ReadPage />} />
          <Route path="shop" element={<ShopPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="admin/reports" element={<AdminReportsPage />} />
          <Route path="chat" element={<ChatPage />} />
          <Route path="chat/:id" element={<ChatPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="u/:username" element={<ProfilePage />} />
          <Route path="*" element={<Navigate to="/feed" replace />} />
        </Route>
      </Routes>
    </HashRouter>
    </>
  )
}

/** Açılıştan sonra, tarayıcı boştayken diğer sayfaları sırayla önceden yükle: geçişlerde bekleme olmasın */
function Prefetch() {
  useEffect(() => {
    let i = 0
    let handle = 0
    const idle = (cb: () => void) => (window.requestIdleCallback ? window.requestIdleCallback(cb, { timeout: 3000 }) : window.setTimeout(cb, 200))
    const next = () => { if (i < PREFETCH.length) PREFETCH[i++]().catch(() => {}).finally(() => { handle = idle(next) }) }
    const start = window.setTimeout(() => { handle = idle(next) }, 1500)
    return () => { clearTimeout(start); if (window.cancelIdleCallback) window.cancelIdleCallback(handle) }
  }, [])
  return null
}

export default function App() {
  const { t } = useTranslation()

  if (!isSupabaseConfigured) {
    return (
      <UpdateGate>
      <div className="grid h-full place-items-center p-8">
        <div className="max-w-md rounded-2xl border border-line bg-panel p-8">
          <h1 className="mb-2 text-xl font-semibold">{t('setup.title')}</h1>
          <p className="text-muted">{t(`setup.${configProblem}`)}</p>
          <p className="mt-3 text-xs text-muted">{t('setup.body')}</p>
        </div>
      </div>
      </UpdateGate>
    )
  }
  return (
    <UpdateGate>
      <AuthProvider>
        <Gate />
      </AuthProvider>
    </UpdateGate>
  )
}
