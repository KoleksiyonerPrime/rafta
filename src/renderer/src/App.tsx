import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import Layout from './components/Layout'
import AuthPage from './pages/AuthPage'
import Onboarding from './pages/Onboarding'
import RecoveryPage from './pages/RecoveryPage'
import ProfilePage from './pages/ProfilePage'
import LibraryPage from './pages/LibraryPage'
import DiscoverPage from './pages/DiscoverPage'
import ClubsPage from './pages/ClubsPage'
import ClubPage from './pages/ClubPage'
import ChallengesPage from './pages/ChallengesPage'
import LoansPage from './pages/LoansPage'
import FeedPage from './pages/FeedPage'
import PostPage from './pages/PostPage'
import ChatPage from './pages/ChatPage'
import ShopPage from './pages/ShopPage'
import SettingsPage from './pages/SettingsPage'
import StoriesPage from './pages/StoriesPage'
import WriteDeskPage from './pages/WriteDeskPage'
import WritingStudioPage from './pages/WritingStudioPage'
import ReadPage from './pages/ReadPage'
import AdminReportsPage from './pages/AdminReportsPage'
import { configProblem, isSupabaseConfigured } from './lib/supabase'
import { AuthProvider, useAuth } from './lib/auth'
import { APP_NAME } from './config'
import UpdateGate from './components/UpdateGate'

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
  )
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
