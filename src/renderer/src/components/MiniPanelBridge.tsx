import { useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../lib/auth'
import { conversationDisplay } from '../lib/chat'
import { spotifyEmbed } from '../lib/music'
import type { MiniState } from '../lib/miniPanel'
import { useAudioPrefs } from '../lib/audioPrefs'
import { useMusic } from './music/MusicProvider'
import { useCall } from './call/CallProvider'
import { useChat } from './chat/ChatProvider'
import { useReadingOptional } from './reading/ReadingProvider'

/**
 * Ana pencere tarafı: müzik ve arama durumunu tepsi mini paneline gönderir,
 * panelden gelen düğmeleri uygular. Pencere küçültülünce YouTube oynatıcısı panele geçer.
 */
export default function MiniPanelBridge() {
  const bridge = window.desktop?.mini
  const { t } = useTranslation()
  const { profile } = useAuth()
  const { conversations } = useChat()
  const music = useMusic()
  const call = useCall()
  const prefs = useAudioPrefs()
  const reading = useReadingOptional()
  const rs = reading?.running ?? null
  const rTitle = reading?.runningWork?.title ?? ''

  const c = music.current
  const active = call.call
  const conv = conversations?.find((x) => x.id === active?.conversationId)
  const speakingKey = [...call.speaking].sort().join(',')

  const state = useMemo<MiniState>(() => {
    const person = (id: string) => {
      if (id === profile?.id) return profile
      return conv?.members.find((m) => m.id === id) ?? null
    }
    return {
      music: c ? {
        title: c.t,
        artist: c.a ?? null,
        source: c.s,
        playing: music.playing,
        canPrev: music.index > 0 || (c.s === 'yt' && music.position > 5),
        canNext: music.index < music.queue.length - 1,
        locked: music.locked,
        yt: music.remoteMount,
        spotify: c.s === 'sp' ? spotifyEmbed(c) : null
      } : null,
      call: active && profile ? {
        title: conv ? conversationDisplay(conv, profile.id).title : t('call.inCall'),
        startedAt: active.startedAt ?? null,
        muted: call.muted,
        people: call.participants.slice(0, 8).map((id) => {
          const p = person(id)
          return {
            id,
            name: id === profile.id ? t('chat.you') : p?.display_name ?? '?',
            avatar: p?.avatar_url ?? null,
            speaking: call.speaking.has(id),
            muted: id === profile.id ? call.muted : !!prefs.peerMuted[id],
            me: id === profile.id
          }
        })
      } : null,
      reading: rs ? {
        title: rTitle,
        startedAt: new Date(rs.started_at).getTime(),
        label: t('reading.running'),
        stopLabel: t('reading.stop')
      } : null
    }
    // Konum her an değiştiği için yalnızca "geri" düğmesinin durumu için kaba bir eşik kullanılır
  }, [c, music.playing, music.index, music.queue.length, music.locked, music.remoteMount, music.position > 5, // eslint-disable-line react-hooks/exhaustive-deps
    active, conv, profile, call.muted, call.participants, speakingKey, prefs.peerMuted, rs, rTitle, t])

  useEffect(() => { bridge?.state(state) }, [bridge, state])

  // Panel açılıp kapanınca oynatıcıyı devret / geri al
  useEffect(() => {
    if (!bridge) return
    const offMode = bridge.onMode((on) => music.setRemote(on === true ? (msg) => bridge.ytOut(msg) : null))
    const offYt = bridge.onYtIn((data) => music.bridge.injectRemote(data))
    return () => { offMode(); offYt() }
  }, [bridge, music.setRemote, music.bridge]) // eslint-disable-line react-hooks/exhaustive-deps

  // Paneldeki düğmeler (dinleyici her zaman güncel fonksiyonları görsün)
  const latest = useRef({ music, call, reading })
  latest.current = { music, call, reading }
  useEffect(() => {
    if (!bridge) return
    return bridge.onCmd((type) => {
      const { music: m, call: k } = latest.current
      switch (type) {
        case 'toggle': m.toggle(); break
        case 'next': m.next(); break
        case 'prev': m.prev(); break
        case 'mute': k.toggleMute(); break
        case 'leave': k.leave(); break
        // Panelden ya da tepsi menüsünden: pencere açılır, sayfa sorulur
        case 'readstop': latest.current.reading?.requestStop(); break
        // Panel kapatıldı: video görünmeyeceği için YouTube durur (kural)
        case 'close': if (m.playing && m.current?.s === 'yt') m.toggle(); break
      }
    })
  }, [bridge])

  return null
}
