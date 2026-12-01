import type { CSSProperties, ReactNode } from 'react'

/* Puan dükkanındaki duvar kağıtları: hepsi SVG/CSS ile çizildi (dış görsel yok, telif sorunu yok). */

const svg = (w: number, h: number, body: string, extra = '') =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}' ${extra}>${body}</svg>`)}")`

// Tekrarlanabilir rastgele sayılar (her açılışta aynı yıldızlar)
function rng(seed: number) {
  return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646 }
}

function stars(n: number, w: number, h: number, seed: number, maxR = 1.4, color = '#fff') {
  const r = rng(seed)
  return Array.from({ length: n }, () =>
    `<circle cx='${(r() * w).toFixed(1)}' cy='${(r() * h).toFixed(1)}' r='${(0.3 + r() * maxR).toFixed(2)}' fill='${color}' opacity='${(0.35 + r() * 0.65).toFixed(2)}'/>`).join('')
}

const noise = svg(300, 300, `<filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0.35  0 0 0 0 0.22  0 0 0 0 0.1  0 0 0 0.55 0'/></filter><rect width='300' height='300' filter='url(#n)'/>`)

// 8 köşeli İran yıldızı deseni
const tehranTile = (() => {
  const s = 120, c = s / 2, R = 42, r = 22
  const pts = Array.from({ length: 16 }, (_, i) => {
    const a = (Math.PI / 8) * i - Math.PI / 2
    const rad = i % 2 === 0 ? R : r
    return `${(c + rad * Math.cos(a)).toFixed(1)},${(c + rad * Math.sin(a)).toFixed(1)}`
  }).join(' ')
  return svg(s, s, `<rect width='${s}' height='${s}' fill='#0b1b3a'/>
    <polygon points='${pts}' fill='#0f6b7a' stroke='#e9c46a' stroke-width='2'/>
    <circle cx='${c}' cy='${c}' r='9' fill='#e9c46a'/>
    <path d='M0 0 L22 0 L0 22Z M${s} 0 L${s - 22} 0 L${s} 22Z M0 ${s} L22 ${s} L0 ${s - 22}Z M${s} ${s} L${s - 22} ${s} L${s} ${s - 22}Z' fill='#1d3b6e' stroke='#e9c46a' stroke-width='1.5'/>
    <circle cx='0' cy='${c}' r='6' fill='#c0392b'/><circle cx='${s}' cy='${c}' r='6' fill='#c0392b'/>
    <circle cx='${c}' cy='0' r='6' fill='#c0392b'/><circle cx='${c}' cy='${s}' r='6' fill='#c0392b'/>`)
})()

const shelvesTile = (() => {
  const r = rng(7)
  const colors = ['#8e3b46', '#2f5d62', '#c9a227', '#5b4b8a', '#a0522d', '#3d6b45', '#b5651d', '#264653', '#e76f51', '#6d597a']
  let x = 6, books = ''
  while (x < 234) {
    const w = 10 + Math.floor(r() * 14), h = 70 + Math.floor(r() * 36), col = colors[Math.floor(r() * colors.length)]
    books += `<rect x='${x}' y='${116 - h}' width='${w}' height='${h}' rx='1.5' fill='${col}'/><rect x='${x + 2}' y='${116 - h + 10}' width='${w - 4}' height='3' fill='#f4e1b0' opacity='.55'/><rect x='${x + 2}' y='${116 - h + 18}' width='${w - 4}' height='1.5' fill='#f4e1b0' opacity='.4'/>`
    x += w + 1 + (r() < 0.12 ? 8 : 0)
  }
  return svg(240, 132, `<rect width='240' height='132' fill='#2b1d12'/>${books}<rect y='116' width='240' height='16' fill='#5c3a1e'/><rect y='116' width='240' height='3' fill='#7a4f2a'/>`)
})()

const filmTile = svg(160, 120, `<rect width='160' height='120' fill='#0d0d0f'/>
  <rect y='18' width='160' height='84' fill='#1b1b1f'/>
  ${Array.from({ length: 8 }, (_, i) => `<rect x='${6 + i * 20}' y='4' width='10' height='9' rx='2' fill='#e8c26a' opacity='.8'/><rect x='${6 + i * 20}' y='107' width='10' height='9' rx='2' fill='#e8c26a' opacity='.8'/>`).join('')}
  <rect x='8' y='24' width='68' height='72' rx='3' fill='#2a2633'/><rect x='84' y='24' width='68' height='72' rx='3' fill='#332a26'/>
  <circle cx='42' cy='60' r='16' fill='none' stroke='#e8c26a' stroke-width='2' opacity='.6'/><path d='M38 52 L50 60 L38 68Z' fill='#e8c26a' opacity='.7'/>`, "preserveAspectRatio='none'")

const sakuraFlower = (x: number, y: number, s: number, o: number) =>
  `<g transform='translate(${x} ${y}) scale(${s})' opacity='${o}'>${[0, 72, 144, 216, 288].map((a) => `<ellipse rx='6' ry='10' cy='-9' fill='#ffc4d6' transform='rotate(${a})'/>`).join('')}<circle r='3.5' fill='#ff7aa2'/></g>`

const sakura = (() => {
  const r = rng(11)
  let petals = ''
  for (let i = 0; i < 40; i++) petals += sakuraFlower(r() * 1600, r() * 900, 0.6 + r() * 1.2, 0.5 + r() * 0.5)
  return svg(1600, 900, `<defs><linearGradient id='g' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#241433'/><stop offset='.6' stop-color='#6b2f5c'/><stop offset='1' stop-color='#e98aa6'/></linearGradient></defs>
    <rect width='1600' height='900' fill='url(#g)'/>
    <path d='M-20 120 C 300 160, 420 60, 700 140 S 1000 260, 1200 200' stroke='#1a0f17' stroke-width='18' fill='none' stroke-linecap='round'/>
    <path d='M380 120 C 420 220, 520 260, 600 320' stroke='#1a0f17' stroke-width='9' fill='none' stroke-linecap='round'/>
    <path d='M900 200 C 940 120, 1040 90, 1100 60' stroke='#1a0f17' stroke-width='8' fill='none' stroke-linecap='round'/>
    ${petals}`, "preserveAspectRatio='xMidYMid slice'")
})()

const istanbul = svg(1600, 900, `<defs>
    <linearGradient id='sky' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#1b1338'/><stop offset='.45' stop-color='#6d2e6b'/><stop offset='.75' stop-color='#ff7e5f'/><stop offset='1' stop-color='#feb47b'/></linearGradient>
    <linearGradient id='sea' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#3b1f45'/><stop offset='1' stop-color='#120b1f'/></linearGradient></defs>
  <rect width='1600' height='900' fill='url(#sky)'/>
  <circle cx='1180' cy='560' r='90' fill='#ffd29a' opacity='.9'/>
  ${stars(60, 1600, 300, 3, 1.1)}
  <g fill='#140c1c'>
    <rect x='0' y='640' width='1600' height='40'/>
    <!-- cami: kubbe + minareler -->
    <path d='M220 640 Q220 520 330 520 Q440 520 440 640Z'/><path d='M260 560 Q260 500 330 500 Q400 500 400 560Z'/>
    <rect x='170' y='420' width='14' height='220'/><path d='M168 420 L177 360 L186 420Z'/>
    <rect x='476' y='420' width='14' height='220'/><path d='M474 420 L483 360 L492 420Z'/>
    <path d='M140 640 Q140 590 190 590 Q240 590 240 640Z'/><path d='M420 640 Q420 590 470 590 Q520 590 520 640Z'/>
    <!-- ikinci cami -->
    <path d='M640 640 Q640 560 715 560 Q790 560 790 640Z'/><rect x='610' y='470' width='11' height='170'/><path d='M608 470 L615.5 420 L623 470Z'/>
    <rect x='808' y='470' width='11' height='170'/><path d='M806 470 L813.5 420 L821 470Z'/>
    <!-- Galata Kulesi -->
    <rect x='980' y='470' width='60' height='170'/><path d='M970 470 L1010 380 L1050 470Z'/><rect x='975' y='470' width='70' height='10'/>
    <!-- evler -->
    ${Array.from({ length: 22 }, (_, i) => `<rect x='${880 + i * 32}' y='${600 - ((i * 37) % 50)}' width='28' height='${40 + ((i * 37) % 50)}'/>`).join('')}
    ${Array.from({ length: 10 }, (_, i) => `<rect x='${i * 22}' y='${610 - ((i * 23) % 30)}' width='20' height='${30 + ((i * 23) % 30)}'/>`).join('')}
  </g>
  <rect y='680' width='1600' height='220' fill='url(#sea)'/>
  ${Array.from({ length: 30 }, (_, i) => `<rect x='${1100 + ((i * 53) % 180)}' y='${700 + i * 6}' width='${30 + ((i * 17) % 60)}' height='2' fill='#ffd29a' opacity='${(0.5 - i * 0.015).toFixed(2)}'/>`).join('')}
  <path d='M300 760 l40 0 l-10 12 l-24 0Z M1400 820 l50 0 l-12 14 l-30 0Z' fill='#0b0612'/>`, "preserveAspectRatio='xMidYMid slice'")

const synthwave = svg(1600, 900, `<defs>
    <linearGradient id='bg' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#0d0221'/><stop offset='.55' stop-color='#2a0a4a'/><stop offset='.56' stop-color='#120326'/><stop offset='1' stop-color='#05010d'/></linearGradient>
    <linearGradient id='sun' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#ffe259'/><stop offset='1' stop-color='#ff2a6d'/></linearGradient>
    <clipPath id='c'><circle cx='800' cy='420' r='190'/></clipPath></defs>
  <rect width='1600' height='900' fill='url(#bg)'/>
  ${stars(90, 1600, 420, 5, 1.2, '#ffd1f7')}
  <g clip-path='url(#c)'><rect x='600' y='230' width='400' height='300' fill='url(#sun)'/>
    ${Array.from({ length: 7 }, (_, i) => `<rect x='600' y='${430 + i * 22}' width='400' height='${4 + i * 2}' fill='#2a0a4a'/>`).join('')}</g>
  <path d='M0 495 L180 380 L330 470 L480 340 L640 495Z M960 495 L1120 360 L1260 450 L1420 330 L1600 495Z' fill='#1a0636' stroke='#ff2a6d' stroke-width='2'/>
  <g stroke='#ff2a6d' stroke-width='2' opacity='.85'>
    ${Array.from({ length: 12 }, (_, i) => { const y = 495 + Math.pow(i / 11, 2) * 405; return `<line x1='0' y1='${y.toFixed(0)}' x2='1600' y2='${y.toFixed(0)}'/>` }).join('')}
    ${Array.from({ length: 25 }, (_, i) => `<line x1='800' y1='495' x2='${(i - 12) * 260 + 800}' y2='900'/>`).join('')}
  </g>
  <text x='800' y='170' text-anchor='middle' font-family='Segoe UI, sans-serif' font-weight='800' font-size='54' fill='none' stroke='#05d9e8' stroke-width='2' letter-spacing='14' opacity='.85'>RAFTA</text>`, "preserveAspectRatio='xMidYMid slice'")

const aurora = svg(1600, 900, `<defs><filter id='b'><feGaussianBlur stdDeviation='40'/></filter>
    <linearGradient id='a1' x1='0' y1='0' x2='1' y2='0'><stop offset='0' stop-color='#00ffa3' stop-opacity='0'/><stop offset='.5' stop-color='#00ffa3'/><stop offset='1' stop-color='#7b5cff' stop-opacity='.2'/></linearGradient>
    <linearGradient id='a2' x1='0' y1='0' x2='1' y2='0'><stop offset='0' stop-color='#7b5cff' stop-opacity='.1'/><stop offset='.6' stop-color='#d16bff'/><stop offset='1' stop-color='#00c2ff' stop-opacity='0'/></linearGradient></defs>
  <rect width='1600' height='900' fill='#040912'/>
  ${stars(160, 1600, 900, 9, 1.1)}
  <g filter='url(#b)' opacity='.85'>
    <path d='M-100 380 C 300 160, 600 520, 900 300 S 1400 200, 1700 360 L1700 470 C 1400 330, 1200 420, 900 420 S 300 300, -100 520Z' fill='url(#a1)'/>
    <path d='M-100 220 C 400 80, 700 300, 1000 160 S 1500 120, 1700 220 L1700 290 C 1400 200, 1100 300, 900 260 S 300 160, -100 300Z' fill='url(#a2)'/>
  </g>
  <path d='M0 900 L0 760 L120 700 L240 760 L380 680 L520 750 L700 690 L860 770 L1000 700 L1160 760 L1320 690 L1460 750 L1600 710 L1600 900Z' fill='#02050a'/>`, "preserveAspectRatio='xMidYMid slice'")

const waves = svg(1600, 900, `<defs><linearGradient id='g' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#06142e'/><stop offset='1' stop-color='#0c5d7a'/></linearGradient></defs>
  <rect width='1600' height='900' fill='url(#g)'/>
  ${[['#0b3b63', 420], ['#0d4f7a', 520], ['#117094', 620], ['#1b8fb0', 720], ['#3fb6c9', 820]].map(([c, y], i) =>
    `<path d='M0 ${y} C 200 ${Number(y) - 60}, 400 ${Number(y) + 60}, 600 ${y} S 1000 ${Number(y) - 60}, 1200 ${y} S 1500 ${Number(y) + 40}, 1600 ${y} L1600 900 L0 900Z' fill='${c}' opacity='${0.75 + i * 0.05}'/>`).join('')}
  ${stars(50, 1600, 380, 13, 1)}`, "preserveAspectRatio='xMidYMid slice'")

const ink = svg(1600, 900, `<defs><filter id='b'><feGaussianBlur stdDeviation='60'/></filter></defs>
  <rect width='1600' height='900' fill='#0d1222'/>
  <g filter='url(#b)'>
    <circle cx='300' cy='250' r='220' fill='#6c4cf5' opacity='.65'/><circle cx='1250' cy='200' r='260' fill='#0fb9b1' opacity='.45'/>
    <circle cx='900' cy='700' r='280' fill='#c2185b' opacity='.4'/><circle cx='150' cy='800' r='200' fill='#1e88e5' opacity='.5'/>
  </g>
  ${(() => { const r = rng(17); return Array.from({ length: 40 }, () => `<circle cx='${(r() * 1600).toFixed(0)}' cy='${(r() * 900).toFixed(0)}' r='${(2 + r() * 9).toFixed(1)}' fill='#ffffff' opacity='${(0.04 + r() * 0.12).toFixed(2)}'/>`).join('') })()}`,
  "preserveAspectRatio='xMidYMid slice'")

const bookSil = (x: number, y: number, s: number, rot: number) =>
  `<g transform='translate(${x} ${y}) rotate(${rot}) scale(${s})' fill='#c7d2fe' opacity='.22'><path d='M0 0 Q30 -12 60 0 L60 70 Q30 58 0 70Z'/><path d='M60 0 Q90 -12 120 0 L120 70 Q90 58 60 70Z'/></g>`

interface Art { style: CSSProperties; layers?: ReactNode }

export const WALLPAPER_ART: Record<string, Art> = {
  parchment: {
    style: {
      backgroundColor: '#c9ab78',
      backgroundImage: `radial-gradient(ellipse at center, rgba(255,240,205,.85) 0%, rgba(201,171,120,.4) 55%, rgba(92,60,25,.9) 100%), ${noise}`,
      backgroundSize: 'cover, 300px 300px'
    }
  },
  ink: { style: { backgroundImage: ink, backgroundSize: 'cover', backgroundPosition: 'center' } },
  waves: { style: { backgroundImage: waves, backgroundSize: 'cover', backgroundPosition: 'center bottom' } },
  filmstrip: { style: { backgroundColor: '#0d0d0f', backgroundImage: filmTile, backgroundSize: '320px 240px' } },
  aurora: { style: { backgroundImage: aurora, backgroundSize: 'cover', backgroundPosition: 'center' } },
  tehran: { style: { backgroundImage: tehranTile, backgroundSize: '120px 120px' } },
  sakura: { style: { backgroundImage: sakura, backgroundSize: 'cover', backgroundPosition: 'center' } },
  shelves: { style: { backgroundImage: shelvesTile, backgroundSize: '360px 198px' } },
  istanbul: { style: { backgroundImage: istanbul, backgroundSize: 'cover', backgroundPosition: 'center bottom' } },
  synthwave: { style: { backgroundImage: synthwave, backgroundSize: 'cover', backgroundPosition: 'center' } },
  starlit: {
    style: { backgroundImage: 'radial-gradient(ellipse at 70% 20%, #1e2a5a 0%, #0a0f26 45%, #04060f 100%)' },
    layers: (
      <>
        <div className="wp-twinkle absolute inset-0" style={{ backgroundImage: svg(800, 600, stars(120, 800, 600, 21, 1.3)), backgroundSize: '800px 600px' }} />
        <div className="wp-twinkle-slow absolute inset-0" style={{ backgroundImage: svg(700, 500, stars(70, 700, 500, 33, 1.8, '#fde68a')), backgroundSize: '700px 500px' }} />
        {/* hilal: boyut kapsayıcıya oranlı (küçük önizlemelerde de doğru görünsün) */}
        <div className="absolute right-[12%] top-[10%] aspect-square w-[7%] rounded-full bg-[#fef3c7] shadow-[0_0_40px_10px_rgba(254,243,199,.3)]" />
        <div className="absolute right-[10%] top-[8%] aspect-square w-[7%] rounded-full bg-[#0a0f26]" style={{ transform: 'translate(-28%, -8%)' }} />
        <div className="wp-float absolute inset-0" style={{ backgroundImage: svg(900, 700, bookSil(80, 120, 1, -12) + bookSil(560, 420, 0.8, 10) + bookSil(320, 560, 0.6, -6) + bookSil(720, 140, 0.7, 14)), backgroundSize: '900px 700px' }} />
      </>
    )
  },
  nebula: {
    style: {
      backgroundColor: '#05030d',
      backgroundImage: [
        'radial-gradient(circle at 30% 35%, rgba(168,85,247,.55), transparent 40%)',
        'radial-gradient(circle at 70% 65%, rgba(236,72,153,.45), transparent 42%)',
        'radial-gradient(circle at 55% 45%, rgba(56,189,248,.35), transparent 38%)',
        svg(600, 600, stars(140, 600, 600, 44, 1.2))
      ].join(','),
      backgroundSize: '160% 160%, 160% 160%, 160% 160%, 600px 600px'
    },
    layers: <div className="wp-twinkle absolute inset-0" style={{ backgroundImage: svg(900, 700, stars(40, 900, 700, 55, 2.2, '#e9d5ff')), backgroundSize: '900px 700px' }} />
  }
}

/** Duvar kağıdını kapsayıcısının tamamını kaplayacak şekilde çizer */
export default function WallpaperArt({ id, className = '' }: { id: string; className?: string }) {
  const art = WALLPAPER_ART[id]
  if (!art) return null
  return (
    <div className={`absolute inset-0 overflow-hidden ${className}`}>
      <div className={`absolute inset-0 ${id === 'nebula' ? 'wp-drift' : ''}`} style={art.style} />
      {art.layers}
    </div>
  )
}
