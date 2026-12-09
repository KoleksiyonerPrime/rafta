import '@fontsource-variable/fraunces/full.css'
import '@fontsource-variable/fraunces/full-italic.css'
import '@fontsource-variable/literata/opsz.css'
import '@fontsource-variable/literata/opsz-italic.css'
import './i18n'
import './index.css'

// Tema, ilk karede doğru görünsün (oturum istemcisini yüklemeden). "Sisteme uy" açıksa
// işletim sisteminin koyu/açık modu değişince de (mini panel dahil) hemen geçer.
function bootTheme() {
  try {
    const saved = JSON.parse(localStorage.getItem('appearance') ?? 'null') as { theme?: string; scale?: string; auto?: { dark: string; light: string } | null } | null
    const dark = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)').matches : true
    const theme = saved?.auto ? (dark ? saved.auto.dark : saved.auto.light) : saved?.theme
    if (theme) document.documentElement.dataset.theme = theme
    if (saved?.scale) document.documentElement.dataset.scale = saved.scale
  } catch { /* yok say */ }
}
bootTheme()
if (typeof matchMedia === 'function') matchMedia('(prefers-color-scheme: dark)').addEventListener('change', bootTheme)

// Tepsi mini paneli aynı paketten ayrı küçük bir pencerede açılır. Oturum istemcisini hiç yüklemez:
// iki pencere aynı anda oturum yenilemeye çalışırsa kullanıcı oturumdan atılabilirdi.
if (location.hash.startsWith('#/mini')) import('./miniMain')
else import('./appMain')
