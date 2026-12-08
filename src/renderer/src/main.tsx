import '@fontsource-variable/fraunces/full.css'
import '@fontsource-variable/fraunces/full-italic.css'
import '@fontsource-variable/literata/opsz.css'
import '@fontsource-variable/literata/opsz-italic.css'
import './i18n'
import './index.css'

// Tema, ilk karede doğru görünsün (oturum istemcisini yüklemeden)
try {
  const saved = JSON.parse(localStorage.getItem('appearance') ?? 'null') as { theme?: string; scale?: string } | null
  if (saved?.theme) document.documentElement.dataset.theme = saved.theme
  if (saved?.scale) document.documentElement.dataset.scale = saved.scale
} catch { /* yok say */ }

// Tepsi mini paneli aynı paketten ayrı küçük bir pencerede açılır. Oturum istemcisini hiç yüklemez:
// iki pencere aynı anda oturum yenilemeye çalışırsa kullanıcı oturumdan atılabilirdi.
if (location.hash.startsWith('#/mini')) import('./miniMain')
else import('./appMain')
