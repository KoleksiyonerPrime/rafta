import { useEffect, useState } from 'react'

const QUERY = '(max-width: 767px)'

/** Telefon genişliği mi? (Masaüstü penceresi en az 960 piksel, bu yüzden orada hep false) */
export function useIsPhone(): boolean {
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia(QUERY).matches)
  useEffect(() => {
    const mq = window.matchMedia(QUERY)
    const on = () => setPhone(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return phone
}
