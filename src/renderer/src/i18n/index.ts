import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import tr from './tr.json'
import en from './en.json'

const saved = (() => {
  try { return localStorage.getItem('lang') } catch { return null }
})()

i18n.use(initReactI18next).init({
  resources: { tr: { translation: tr }, en: { translation: en } },
  lng: saved ?? (navigator.language.startsWith('tr') ? 'tr' : 'en'),
  fallbackLng: 'en',
  interpolation: { escapeValue: false }
})

i18n.on('languageChanged', (lng) => {
  try { localStorage.setItem('lang', lng) } catch { /* yok say */ }
  document.documentElement.lang = lng
})

export default i18n
