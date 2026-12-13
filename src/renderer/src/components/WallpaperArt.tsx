import type { CSSProperties, ReactNode } from 'react'
import { useMotionContainer } from '../lib/motion'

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


// ---------- 0020: yeni duvar kağıtları ----------

const notebookTile = (() => {
  const lines = Array.from({ length: 15 }, (_, i) => `<line x1='0' y1='${32 + i * 32}' x2='600' y2='${32 + i * 32}' stroke='#9cb8e0' stroke-width='1.2' opacity='.75'/>`).join('')
  return svg(600, 480, `<rect width='600' height='480' fill='#fbf7ee'/>${lines}
    <line x1='76' y1='0' x2='76' y2='480' stroke='#e57373' stroke-width='1.6'/>
    <g fill='none' stroke='#2b4a9b' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' opacity='.55'>
      <path d='M180 140 l8 -20 l8 20 l-20 -12 h24 z'/>
      <path d='M420 330 c 0 -12 18 -12 18 0 s -26 18 -30 0 s 36 -30 42 0 s -44 36 -54 0'/>
      <path d='M470 110 q 30 -20 60 0 m -10 -8 l 10 8 l -12 6'/>
      <path d='M150 380 q 10 -18 20 0 t 20 0 t 20 0 t 20 0'/>
      <circle cx='300' cy='230' r='5'/><path d='M300 210 v-8 M300 250 v8 M280 230 h-8 M320 230 h8'/>
    </g>`)
})()

const terrazzoTile = (() => {
  const r = rng(29)
  const cols = ['#e07a5f', '#3d405b', '#81b29a', '#f2cc8f', '#c9ada7', '#264653', '#e9c46a']
  let chips = ''
  for (let i = 0; i < 46; i++) {
    const cx = r() * 300, cy = r() * 300, sz = 3 + r() * 11, n = 3 + Math.floor(r() * 3), rot = r() * Math.PI
    const pts = Array.from({ length: n }, (_, k) => {
      const a = rot + (Math.PI * 2 * k) / n, d = sz * (0.6 + r() * 0.6)
      return `${(cx + d * Math.cos(a)).toFixed(1)},${(cy + d * Math.sin(a)).toFixed(1)}`
    }).join(' ')
    chips += `<polygon points='${pts}' fill='${cols[Math.floor(r() * cols.length)]}' opacity='${(0.7 + r() * 0.3).toFixed(2)}'/>`
  }
  return svg(300, 300, `<rect width='300' height='300' fill='#efe6d8'/>${chips}`)
})()

const retro = svg(1600, 900, `<rect width='1600' height='900' fill='#f4e4c1'/>
  ${['#4a2c2a', '#a0442c', '#d9732f', '#ecaa3a', '#f4d06f'].map((c, i) => `<circle cx='0' cy='900' r='${1150 - i * 150}' fill='${c}'/>`).join('')}
  <circle cx='0' cy='900' r='400' fill='#f4e4c1'/>
  ${['#4a2c2a', '#a0442c', '#d9732f', '#ecaa3a'].map((c, i) => `<circle cx='1600' cy='0' r='${520 - i * 110}' fill='${c}'/>`).join('')}
  <circle cx='1600' cy='0' r='90' fill='#f4e4c1'/>`, "preserveAspectRatio='xMidYMid slice'")

const coffee = (() => {
  const r = rng(41)
  let beans = ''
  for (let i = 0; i < 26; i++) {
    const x = r() * 1600, y = r() * 900, rot = r() * 180
    beans += `<g transform='translate(${x.toFixed(0)} ${y.toFixed(0)}) rotate(${rot.toFixed(0)})'><ellipse rx='15' ry='10' fill='#3b2314'/><path d='M-12 0 Q0 -5 12 0' stroke='#1c0f08' stroke-width='2.4' fill='none'/></g>`
  }
  const ring = (x: number, y: number, rr: number) => `<circle cx='${x}' cy='${y}' r='${rr}' fill='none' stroke='#6b3e1f' stroke-width='9' opacity='.25'/><circle cx='${x + 6}' cy='${y - 4}' r='${rr - 4}' fill='none' stroke='#6b3e1f' stroke-width='3' opacity='.2'/>`
  return svg(1600, 900, `<defs><radialGradient id='g' cx='.5' cy='.5' r='.75'><stop offset='0' stop-color='#8a5a36'/><stop offset='1' stop-color='#3a2214'/></radialGradient>
      <radialGradient id='c' cx='.45' cy='.4' r='.6'><stop offset='0' stop-color='#b07040'/><stop offset='.5' stop-color='#5a2f14'/><stop offset='1' stop-color='#2b1408'/></radialGradient></defs>
    <rect width='1600' height='900' fill='url(#g)'/>
    ${Array.from({ length: 18 }, (_, i) => `<rect y='${i * 50}' width='1600' height='2' fill='#2a170c' opacity='.25'/>`).join('')}
    ${ring(300, 220, 90)}${ring(1300, 700, 80)}${ring(520, 760, 70)}
    <ellipse cx='1060' cy='380' rx='240' ry='240' fill='#000' opacity='.25'/>
    <circle cx='1040' cy='360' r='230' fill='#f5efe6'/><circle cx='1040' cy='360' r='175' fill='#e8dfd2'/>
    <circle cx='1040' cy='360' r='150' fill='url(#c)'/>
    <path d='M1040 300 c -40 0 -52 40 -30 64 l30 34 l30 -34 c 22 -24 10 -64 -30 -64z' fill='#e9c9a0' opacity='.85'/>
    <path d='M1270 330 q 90 0 90 50 t -90 50' fill='none' stroke='#f5efe6' stroke-width='30' stroke-linecap='round'/>
    ${beans}`, "preserveAspectRatio='xMidYMid slice'")
})()

const balloon = (x: number, y: number, s: number, c1: string, c2: string) =>
  `<g transform='translate(${x} ${y}) scale(${s})'>
    <path d='M0 -60 C 40 -60 48 -20 30 10 L 12 34 L -12 34 L -30 10 C -48 -20 -40 -60 0 -60Z' fill='${c1}'/>
    <path d='M0 -60 C 16 -60 20 -20 12 10 L 5 34 L -5 34 L -12 10 C -20 -20 -16 -60 0 -60Z' fill='${c2}'/>
    <path d='M-10 34 L-8 46 M10 34 L8 46' stroke='#3a2a2a' stroke-width='1.5'/><rect x='-9' y='46' width='18' height='12' rx='2' fill='#6b4226'/></g>`

const cappadocia = (() => {
  const r = rng(53)
  const palette = [['#e63946', '#f1faee'], ['#f4a261', '#e76f51'], ['#2a9d8f', '#e9c46a'], ['#ffb703', '#fb8500'], ['#8338ec', '#ff006e'], ['#219ebc', '#ffb703']]
  let balloons = ''
  for (let i = 0; i < 16; i++) {
    const [a, b] = palette[i % palette.length]
    balloons += balloon(80 + r() * 1440, 120 + r() * 420, 0.35 + r() * 0.9, a, b)
  }
  const chimney = (x: number, w: number, h: number) => `<path d='M${x} 900 L${x} ${900 - h + 40} Q${x} ${900 - h} ${x + w / 2} ${900 - h - 10} Q${x + w} ${900 - h} ${x + w} ${900 - h + 40} L${x + w} 900Z'/><path d='M${x - 8} ${900 - h + 6} Q${x + w / 2} ${900 - h - 60} ${x + w + 8} ${900 - h + 6}Z'/>`
  return svg(1600, 900, `<defs><linearGradient id='s' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#5b7db1'/><stop offset='.55' stop-color='#f2b5a0'/><stop offset='1' stop-color='#ffd9a0'/></linearGradient></defs>
    <rect width='1600' height='900' fill='url(#s)'/>
    <circle cx='300' cy='720' r='110' fill='#fff2c9' opacity='.9'/>
    ${balloons}
    <path d='M0 760 Q 200 700 420 740 T 900 720 T 1600 730 L1600 900 L0 900Z' fill='#c98b6b'/>
    <g fill='#9c5f45'>${chimney(120, 70, 230)}${chimney(230, 50, 180)}${chimney(560, 90, 260)}${chimney(700, 60, 200)}${chimney(1080, 80, 250)}${chimney(1220, 55, 190)}${chimney(1420, 75, 220)}</g>
    <path d='M0 840 Q 400 800 800 840 T 1600 830 L1600 900 L0 900Z' fill='#7a4632'/>`, "preserveAspectRatio='xMidYMid slice'")
})()

const pineRow = (y: number, h: number, color: string, seed: number) => {
  const r = rng(seed)
  let x = -40, d = `M-40 900 L-40 ${y}`
  while (x < 1660) {
    const w = 70 + r() * 70, th = h * (0.55 + r() * 0.7)
    d += ` L${(x + w / 2).toFixed(0)} ${(y - th).toFixed(0)} L${(x + w).toFixed(0)} ${y}`
    x += w * (0.55 + r() * 0.4)
  }
  return `<path d='${d} L1660 900Z' fill='${color}'/>`
}

const pines = svg(1600, 900, `<defs><linearGradient id='s' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#cfd9d4'/><stop offset='1' stop-color='#eef2ec'/></linearGradient>
    <linearGradient id='m' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#eef2ec' stop-opacity='0'/><stop offset='.65' stop-color='#eef2ec' stop-opacity='.7'/><stop offset='1' stop-color='#eef2ec' stop-opacity='0'/></linearGradient></defs>
  <rect width='1600' height='900' fill='url(#s)'/>
  <circle cx='1150' cy='260' r='70' fill='#fffdf2' opacity='.8'/>
  ${pineRow(420, 120, '#a9bdb5', 61)}<rect y='340' width='1600' height='200' fill='url(#m)'/>
  ${pineRow(540, 150, '#7f9a90', 62)}<rect y='460' width='1600' height='200' fill='url(#m)'/>
  ${pineRow(680, 190, '#4f6e64', 63)}<rect y='600' width='1600' height='200' fill='url(#m)' opacity='.6'/>
  ${pineRow(850, 240, '#24392f', 64)}`, "preserveAspectRatio='xMidYMid slice'")

const dunes = svg(1600, 900, `<defs><linearGradient id='s' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#0b1033'/><stop offset='.6' stop-color='#3b2a5c'/><stop offset='1' stop-color='#9a5a6e'/></linearGradient>
    <linearGradient id='d1' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#d98e5f'/><stop offset='1' stop-color='#8c4a3a'/></linearGradient>
    <linearGradient id='d2' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#b5664a'/><stop offset='1' stop-color='#5e2d2c'/></linearGradient></defs>
  <rect width='1600' height='900' fill='url(#s)'/>
  ${stars(140, 1600, 520, 71, 1.2)}
  <circle cx='1220' cy='240' r='80' fill='#fff4d6'/><circle cx='1220' cy='240' r='130' fill='#fff4d6' opacity='.08'/>
  <path d='M0 620 C 300 520 520 560 760 640 S 1300 560 1600 600 L1600 900 L0 900Z' fill='url(#d1)'/>
  <path d='M0 760 C 260 680 600 700 900 780 S 1400 720 1600 740 L1600 900 L0 900Z' fill='url(#d2)'/>
  <path d='M380 640 l6 -40 l6 40 M376 616 h8 v-10 M392 622 h8 v-14' stroke='#2b1520' stroke-width='5' fill='none' stroke-linecap='round'/>
  <g fill='#2b1520'><circle cx='1040' cy='665' r='9'/><path d='M1000 680 q 20 -40 40 -20 q 10 -20 30 0 l 0 6 l-70 0z'/><path d='M1006 680 v22 M1062 680 v22' stroke='#2b1520' stroke-width='5'/></g>`, "preserveAspectRatio='xMidYMid slice'")

const halftone = svg(1600, 900, `<defs>
    <pattern id='d' width='22' height='22' patternUnits='userSpaceOnUse' patternTransform='rotate(20)'><circle cx='11' cy='11' r='4.5' fill='#e63946'/></pattern>
    <radialGradient id='f' cx='.5' cy='.5' r='.6'><stop offset='0' stop-color='#fff' stop-opacity='1'/><stop offset='1' stop-color='#fff' stop-opacity='0'/></radialGradient>
    <mask id='m'><rect width='1600' height='900' fill='url(#f)'/></mask></defs>
  <rect width='1600' height='900' fill='#ffd60a'/>
  <g fill='#ffea70'>${Array.from({ length: 24 }, (_, i) => { const a = (Math.PI * 2 * i) / 24, b = a + Math.PI / 24; return `<path d='M800 450 L${(800 + 2000 * Math.cos(a)).toFixed(0)} ${(450 + 2000 * Math.sin(a)).toFixed(0)} L${(800 + 2000 * Math.cos(b)).toFixed(0)} ${(450 + 2000 * Math.sin(b)).toFixed(0)}Z'/>` }).join('')}</g>
  <rect width='1600' height='900' fill='url(#d)' opacity='.55' mask='url(#m)'/>
  <path d='M560 300 L700 330 L760 210 L820 330 L980 280 L900 400 L1060 460 L900 500 L960 640 L820 560 L760 690 L700 560 L540 620 L620 490 L470 440 L630 400Z' fill='#fff' stroke='#111' stroke-width='8' stroke-linejoin='round'/>
  <text x='765' y='488' text-anchor='middle' font-family='Impact, Arial Black, sans-serif' font-size='96' fill='#e63946' stroke='#111' stroke-width='5' transform='rotate(-8 765 460)'>OKU!</text>
  <rect width='1600' height='900' fill='none' stroke='#111' stroke-width='16'/>`, "preserveAspectRatio='xMidYMid slice'")

const lighthouse = svg(1600, 900, `<defs><linearGradient id='s' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#050b1f'/><stop offset='1' stop-color='#1d3557'/></linearGradient>
    <linearGradient id='b' x1='0' y1='0' x2='1' y2='0'><stop offset='0' stop-color='#fff3b0' stop-opacity='.55'/><stop offset='1' stop-color='#fff3b0' stop-opacity='0'/></linearGradient>
    <linearGradient id='sea' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#14284a'/><stop offset='1' stop-color='#050b1f'/></linearGradient></defs>
  <rect width='1600' height='900' fill='url(#s)'/>
  ${stars(170, 1600, 600, 83, 1.2)}
  <path d='M455 302 L1600 160 L1600 420Z' fill='url(#b)'/>
  <rect y='640' width='1600' height='260' fill='url(#sea)'/>
  ${Array.from({ length: 26 }, (_, i) => `<rect x='${560 + ((i * 97) % 900)}' y='${652 + i * 9}' width='${40 + ((i * 31) % 120)}' height='2' fill='#fff3b0' opacity='${(0.4 - i * 0.013).toFixed(2)}'/>`).join('')}
  <path d='M240 900 L250 680 Q 330 620 440 650 Q 560 610 640 690 L700 900Z' fill='#0b1424'/>
  <path d='M390 650 L405 330 L455 330 L470 650Z' fill='#eef2f7'/>
  <path d='M398 560 L462 560 L466 610 L394 610Z M402 440 L458 440 L461 490 L399 490Z' fill='#d62828'/>
  <rect x='398' y='318' width='64' height='14' fill='#1b2433'/><rect x='410' y='282' width='40' height='36' fill='#fff3b0'/>
  <circle cx='430' cy='300' r='40' fill='#fff3b0' opacity='.25'/>
  <path d='M402 282 L430 252 L458 282Z' fill='#1b2433'/>`, "preserveAspectRatio='xMidYMid slice'")

const pixelcity = (() => {
  const r = rng(97)
  let bld = '', win = ''
  let x = 0
  while (x < 400) {
    const w = 12 + Math.floor(r() * 5) * 4, h = 40 + Math.floor(r() * 18) * 6
    bld += `<rect x='${x}' y='${225 - h}' width='${w}' height='${h}' fill='${r() < 0.5 ? '#1a1033' : '#22163f'}'/>`
    for (let wy = 225 - h + 4; wy < 218; wy += 6) for (let wx = x + 2; wx < x + w - 2; wx += 4) if (r() < 0.35) win += `<rect x='${wx}' y='${wy}' width='2' height='3' fill='${r() < 0.8 ? '#ffd166' : '#06d6a0'}'/>`
    x += w + (r() < 0.3 ? 2 : 0)
  }
  return svg(400, 225, `<defs><linearGradient id='s' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#2b0f54'/><stop offset='.7' stop-color='#ab1f65'/><stop offset='1' stop-color='#ff6b35'/></linearGradient></defs>
    <rect width='400' height='225' fill='url(#s)'/>
    ${stars(40, 400, 110, 98, 0.4)}
    <rect x='300' y='30' width='24' height='24' fill='#ffe8b0'/><rect x='296' y='34' width='32' height='16' fill='#ffe8b0'/><rect x='308' y='36' width='6' height='6' fill='#f2d38a'/>
    ${bld}${win}<rect y='219' width='400' height='6' fill='#0d0820'/>`, "preserveAspectRatio='xMidYMid slice' shape-rendering='crispEdges'")
})()

const ephesus = svg(1600, 900, `<defs><linearGradient id='s' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#2d1b3d'/><stop offset='.5' stop-color='#c0532f'/><stop offset='1' stop-color='#f6c177'/></linearGradient></defs>
  <rect width='1600' height='900' fill='url(#s)'/>
  <circle cx='800' cy='600' r='160' fill='#ffd98a' opacity='.85'/>
  <g fill='#2a1620'>
    <rect x='360' y='760' width='880' height='140'/><rect x='340' y='740' width='920' height='24'/>
    <rect x='380' y='420' width='840' height='30'/><rect x='400' y='400' width='800' height='22'/>
    ${Array.from({ length: 8 }, (_, i) => `<rect x='${410 + i * 108}' y='450' width='34' height='290'/><rect x='${402 + i * 108}' y='440' width='50' height='14'/><rect x='${402 + i * 108}' y='730' width='50' height='14'/>`).join('')}
    <path d='M420 400 L560 330 L700 400Z M900 400 L1040 330 L1180 400Z'/>
    ${Array.from({ length: 4 }, (_, i) => `<rect x='${470 + i * 200}' y='240' width='26' height='160'/><rect x='${462 + i * 200}' y='230' width='42' height='12'/>`).join('')}
    <rect x='440' y='210' width='720' height='24'/>
    <path d='M560 210 L800 150 L1040 210Z'/>
    <rect x='0' y='840' width='1600' height='60'/>
    <rect x='120' y='600' width='30' height='240'/><rect x='112' y='590' width='46' height='12'/><rect x='200' y='680' width='30' height='160'/>
    <rect x='1400' y='640' width='30' height='200'/><rect x='1392' y='630' width='46' height='12'/><rect x='1480' y='720' width='30' height='120'/>
  </g>
  <g fill='#2a1620' opacity='.6'>${Array.from({ length: 3 }, (_, i) => `<rect x='${488 + i * 216}' y='560' width='70' height='180' rx='35' ry='35' fill='#ffd98a' opacity='.5'/>`).join('')}</g>`, "preserveAspectRatio='xMidYMid slice'")

// Hareketli katmanlar: döşeme yüksekliği kadar kaydırılınca kesintisiz döner
const rainTile = (w: number, h: number, n: number, seed: number, op: number) => {
  const r = rng(seed)
  return svg(w, h, Array.from({ length: n }, () => {
    const x = r() * w, y = r() * h, l = 14 + r() * 22
    return `<line x1='${x.toFixed(1)}' y1='${y.toFixed(1)}' x2='${(x - 3).toFixed(1)}' y2='${(y + l).toFixed(1)}' stroke='#cfe3ff' stroke-width='1.2' opacity='${(op * (0.5 + r() * 0.5)).toFixed(2)}' stroke-linecap='round'/>`
  }).join(''))
}

const flakeTile = (w: number, h: number, n: number, seed: number, maxR: number) => {
  const r = rng(seed)
  return svg(w, h, Array.from({ length: n }, () =>
    `<circle cx='${(r() * w).toFixed(1)}' cy='${(r() * h).toFixed(1)}' r='${(0.8 + r() * maxR).toFixed(2)}' fill='#fff' opacity='${(0.5 + r() * 0.5).toFixed(2)}'/>`).join(''))
}

const glowTile = (w: number, h: number, n: number, seed: number) => {
  const r = rng(seed)
  return svg(w, h, `<defs><radialGradient id='g'><stop offset='0' stop-color='#fbff9a'/><stop offset='.35' stop-color='#d8f36a' stop-opacity='.6'/><stop offset='1' stop-color='#d8f36a' stop-opacity='0'/></radialGradient></defs>` +
    Array.from({ length: n }, () => `<circle cx='${(r() * w).toFixed(1)}' cy='${(r() * h).toFixed(1)}' r='${(6 + r() * 8).toFixed(1)}' fill='url(#g)'/>`).join(''))
}

const rainBg = (() => {
  const r = rng(101)
  const cols = ['#ff9f1c', '#ff4d6d', '#4cc9f0', '#f72585', '#ffd166']
  let bokeh = ''
  for (let i = 0; i < 34; i++) bokeh += `<circle cx='${(r() * 1600).toFixed(0)}' cy='${(380 + r() * 520).toFixed(0)}' r='${(20 + r() * 60).toFixed(0)}' fill='${cols[Math.floor(r() * cols.length)]}' opacity='${(0.15 + r() * 0.35).toFixed(2)}'/>`
  return svg(1600, 900, `<defs><linearGradient id='s' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#0a1020'/><stop offset='1' stop-color='#1b2440'/></linearGradient><filter id='b'><feGaussianBlur stdDeviation='14'/></filter></defs>
    <rect width='1600' height='900' fill='url(#s)'/><g filter='url(#b)'>${bokeh}</g>
    <rect width='1600' height='900' fill='#0a1020' opacity='.25'/>`, "preserveAspectRatio='xMidYMid slice'")
})()

const firefliesBg = (() => {
  const tree = (x: number, s: number) => `<g transform='translate(${x} 900) scale(${s})'><rect x='-10' y='-140' width='20' height='140'/><path d='M0 -420 L-80 -260 L-40 -260 L-110 -140 L110 -140 L40 -260 L80 -260Z'/></g>`
  return svg(1600, 900, `<defs><radialGradient id='s' cx='.5' cy='.3' r='.8'><stop offset='0' stop-color='#2a5a52'/><stop offset='.6' stop-color='#0f2a2a'/><stop offset='1' stop-color='#041312'/></radialGradient></defs>
    <rect width='1600' height='900' fill='url(#s)'/>
    ${stars(70, 1600, 400, 113, 0.9, '#d9f7e6')}
    <g fill='#0b1f1d'>${tree(100, 1.3)}${tree(330, 0.9)}${tree(1300, 1.1)}${tree(1500, 1.5)}${tree(1120, 0.7)}</g>
    <path d='M0 840 Q 400 790 800 830 T 1600 820 L1600 900 L0 900Z' fill='#051615'/>
    <g fill='#03100f'>${tree(-20, 1.7)}${tree(1640, 1.8)}</g>`, "preserveAspectRatio='xMidYMid slice'")
})()

const snowBg = (() => {
  const tree = (x: number, y: number, s: number) => `<g transform='translate(${x} ${y}) scale(${s})'><path d='M0 -160 L-50 -60 L-30 -60 L-70 0 L70 0 L30 -60 L50 -60Z' fill='#16324a'/><path d='M0 -160 L-22 -116 L22 -116Z M-36 -66 L-18 -82 L0 -70 L18 -82 L36 -66 L30 -60 L-30 -60Z' fill='#eaf4ff'/></g>`
  return svg(1600, 900, `<defs><linearGradient id='s' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#0d1b3a'/><stop offset='.7' stop-color='#2c4a78'/><stop offset='1' stop-color='#6f8fbf'/></linearGradient></defs>
    <rect width='1600' height='900' fill='url(#s)'/>
    ${stars(60, 1600, 360, 127, 0.9)}
    <circle cx='300' cy='200' r='60' fill='#f2f6ff' opacity='.9'/>
    <path d='M0 650 Q 400 560 800 640 T 1600 600 L1600 900 L0 900Z' fill='#b9cde6'/>
    ${tree(1100, 640, 1)}${tree(1180, 620, 0.7)}${tree(1250, 630, 0.85)}${tree(200, 680, 0.8)}
    <path d='M0 760 Q 500 690 1000 760 T 1600 740 L1600 900 L0 900Z' fill='#e6eff9'/>
    ${tree(560, 770, 1.3)}${tree(680, 780, 0.9)}
    <rect x='1380' y='700' width='120' height='80' fill='#5a3a2a'/><path d='M1366 704 L1440 650 L1514 704Z' fill='#f4f8ff'/><rect x='1410' y='722' width='26' height='22' fill='#ffcf6e'/>`, "preserveAspectRatio='xMidYMid slice'")
})()

/** Sürekli düşen/kayan katman. --fy döşeme yüksekliğine eşit olmalı. */
const fall = (image: string, w: number, h: number, seconds: number, opacity = 1) => ({
  backgroundImage: image, backgroundSize: `${w}px ${h}px`, opacity,
  ['--fy' as string]: `${h}px`, animationDuration: `${seconds}s`
}) as CSSProperties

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
    // Bulutsu: renk bulutları ayrı katmanlarda yalnızca transform ile süzülür (her karede yeniden boyama yok)
    style: { backgroundColor: '#05030d', backgroundImage: svg(600, 600, stars(140, 600, 600, 44, 1.2)), backgroundSize: '600px 600px' },
    layers: (
      <>
        <div className="wp-drift absolute -inset-[30%]" style={{ backgroundImage: 'radial-gradient(circle at 38% 41%, rgba(168,85,247,.55), transparent 25%), radial-gradient(circle at 53% 47%, rgba(56,189,248,.35), transparent 24%)' }} />
        <div className="wp-drift-rev absolute -inset-[30%]" style={{ backgroundImage: 'radial-gradient(circle at 62% 59%, rgba(236,72,153,.45), transparent 26%)' }} />
        <div className="wp-twinkle absolute inset-0" style={{ backgroundImage: svg(900, 700, stars(40, 900, 700, 55, 2.2, '#e9d5ff')), backgroundSize: '900px 700px' }} />
      </>
    )
  },
  notebook: { style: { backgroundImage: notebookTile, backgroundSize: '600px 480px' } },
  terrazzo: { style: { backgroundImage: terrazzoTile, backgroundSize: '300px 300px' } },
  retro: { style: { backgroundImage: retro, backgroundSize: 'cover', backgroundPosition: 'center' } },
  coffee: { style: { backgroundImage: coffee, backgroundSize: 'cover', backgroundPosition: 'center' } },
  cappadocia: { style: { backgroundImage: cappadocia, backgroundSize: 'cover', backgroundPosition: 'center bottom' } },
  pines: { style: { backgroundImage: pines, backgroundSize: 'cover', backgroundPosition: 'center bottom' } },
  dunes: { style: { backgroundImage: dunes, backgroundSize: 'cover', backgroundPosition: 'center bottom' } },
  halftone: { style: { backgroundImage: halftone, backgroundSize: 'cover', backgroundPosition: 'center' } },
  lighthouse: { style: { backgroundImage: lighthouse, backgroundSize: 'cover', backgroundPosition: 'left bottom' } },
  pixelcity: { style: { backgroundImage: pixelcity, backgroundSize: 'cover', backgroundPosition: 'center bottom', imageRendering: 'pixelated' } },
  ephesus: { style: { backgroundImage: ephesus, backgroundSize: 'cover', backgroundPosition: 'center bottom' } },
  rain: {
    style: { backgroundImage: rainBg, backgroundSize: 'cover', backgroundPosition: 'center' },
    layers: (
      <>
        <div className="wp-fall absolute inset-0" style={fall(rainTile(300, 300, 40, 131, 0.35), 300, 300, 1.4)} />
        <div className="wp-fall absolute inset-0" style={fall(rainTile(420, 420, 30, 137, 0.6), 420, 420, 0.9)} />
      </>
    )
  },
  fireflies: {
    style: { backgroundImage: firefliesBg, backgroundSize: 'cover', backgroundPosition: 'center bottom' },
    layers: (
      <>
        <div className="wp-hover absolute -inset-8"><div className="wp-twinkle absolute inset-0" style={{ backgroundImage: glowTile(420, 320, 10, 141), backgroundSize: '420px 320px' }} /></div>
        <div className="wp-hover-slow absolute -inset-8"><div className="wp-twinkle-slow absolute inset-0" style={{ backgroundImage: glowTile(560, 440, 9, 149), backgroundSize: '560px 440px' }} /></div>
      </>
    )
  },
  snowfall: {
    style: { backgroundImage: snowBg, backgroundSize: 'cover', backgroundPosition: 'center bottom' },
    layers: (
      <>
        <div className="wp-fall absolute inset-0" style={fall(flakeTile(400, 400, 50, 151, 1.4), 400, 400, 14, 0.7)} />
        <div className="wp-sway absolute -inset-x-8 inset-y-0"><div className="wp-fall absolute inset-0" style={fall(flakeTile(600, 600, 30, 157, 3), 600, 600, 9)} /></div>
      </>
    )
  }
}

/** Duvar kağıdını kapsayıcısının tamamını kaplayacak şekilde çizer */
export default function WallpaperArt({ id, className = '' }: { id: string; className?: string }) {
  const art = WALLPAPER_ART[id]
  // Animasyonlar 30 kare/sn adımlarla ilerler, pencere arka plandayken durur
  const ref = useMotionContainer<HTMLDivElement>(id)
  if (!art) return null
  return (
    <div ref={ref} className={`absolute inset-0 overflow-hidden ${className}`}>
      <div className="absolute inset-0" style={art.style} />
      {art.layers}
    </div>
  )
}
