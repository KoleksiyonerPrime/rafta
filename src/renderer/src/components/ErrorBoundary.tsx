import { Component, type ErrorInfo, type ReactNode } from 'react'
import i18n from 'i18next'

/** Arayüzde beklenmeyen bir hata olursa boş pencere yerine açıklama ve "yeniden yükle" gösterir */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Rafta arayüz hatası:', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    const tr = i18n.language !== 'en'
    return (
      <div className="grid h-full place-items-center p-8">
        <div className="card max-w-lg">
          <h1 className="mb-2 text-xl font-semibold">{tr ? 'Bir şeyler ters gitti' : 'Something went wrong'}</h1>
          <p className="mb-4 text-sm text-muted">
            {tr ? 'Uygulama beklenmeyen bir hatayla karşılaştı. Yeniden yüklemeyi dene; sorun sürerse aşağıdaki mesajı paylaş.'
                : 'The app hit an unexpected error. Try reloading; if it keeps happening, share the message below.'}
          </p>
          <pre className="mb-4 max-h-40 overflow-auto whitespace-pre-wrap rounded-lg bg-panel-2 p-3 text-xs text-red-300">{String(this.state.error?.message ?? this.state.error)}</pre>
          <button className="btn btn-primary" onClick={() => location.reload()}>{tr ? 'Yeniden yükle' : 'Reload'}</button>
        </div>
      </div>
    )
  }
}
