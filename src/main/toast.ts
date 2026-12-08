import { BrowserWindow, screen } from 'electron'

/**
 * Steam benzeri bildirim kutusu: ekranın sağ altında küçük bir pencere.
 *  - Odağı çalmaz (focusable: false + showInactive): oyun ya da açık pencere küçülmez.
 *  - Birkaç saniye sonra kendiliğinden kapanır; fare üstündeyken bekler.
 *  - Pencere yalnızca görünen kutular kadar büyüktür, boş yer tıklamaları engellemez.
 * Kutu sayfası Node'a erişemez; tıklama ve kapanma bilgisi konsol mesajıyla gelir.
 */
export interface Toast {
  title: string
  body: string
  /** Tıklanınca uygulamada açılacak sayfa */
  path: string
  /** https ile başlayan profil fotoğrafı; yoksa uygulama simgesi */
  avatar?: string | null
  /** Saniye */
  duration?: number
  /** Tıklanınca okundu sayılacak zil bildirimi */
  readId?: string
}

const WIDTH = 360
const ITEM = 84
const GAP = 8
const MARGIN = 12
const MAX = 3

interface Item extends Toast { id: number }

export function createToaster(opts: { icon: string; onClick: (t: Toast) => void }) {
  let win: BrowserWindow | null = null
  let ready: Promise<void> | null = null
  let items: Item[] = []
  let seq = 0

  function ensure(): Promise<void> {
    if (win && !win.isDestroyed() && ready) return ready
    win = new BrowserWindow({
      width: WIDTH, height: ITEM, show: false, frame: false, transparent: true, resizable: false,
      movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, focusable: false, alwaysOnTop: true, hasShadow: false,
      backgroundColor: '#00000000',
      webPreferences: { sandbox: true, contextIsolation: true, autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false }
    })
    win.setAlwaysOnTop(true, 'screen-saver')
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    win.webContents.on('console-message', (event) => {
      const m = /^rafta-toast:(click|done):(\d+)$/.exec(event.message)
      if (!m) return
      const item = items.find((x) => x.id === Number(m[2]))
      if (m[1] === 'click' && item) opts.onClick(item)
      remove(Number(m[2]))
    })
    win.on('closed', () => { win = null; ready = null; items = [] })
    ready = win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(PAGE)).then(() => {})
    return ready
  }

  function layout() {
    if (!win || win.isDestroyed()) return
    if (!items.length) { win.hide(); return }
    const area = screen.getPrimaryDisplay().workArea
    const height = items.length * ITEM + (items.length - 1) * GAP
    win.setBounds({
      x: area.x + area.width - WIDTH - MARGIN,
      y: area.y + area.height - height - MARGIN,
      width: WIDTH, height
    })
    if (!win.isVisible()) win.showInactive()
    win.setAlwaysOnTop(true, 'screen-saver')
  }

  function remove(id: number) {
    const before = items.length
    items = items.filter((x) => x.id !== id)
    if (items.length !== before) { render(); layout() }
  }

  function render() {
    if (!win || win.isDestroyed()) return
    const data = items.map((x) => ({
      id: x.id, title: x.title.slice(0, 100), body: x.body.slice(0, 200),
      avatar: x.avatar && /^https:\/\//.test(x.avatar) ? x.avatar : opts.icon,
      duration: Math.min(Math.max(x.duration ?? 5, 2), 60)
    }))
    win.webContents.executeJavaScript(`window.render(${JSON.stringify(data)})`).catch(() => {})
  }

  return {
    async show(t: Toast) {
      await ensure()
      const item: Item = { ...t, id: ++seq }
      items = [...items, item].slice(-MAX) // en yeni altta; fazlası en eskiden düşer
      render()
      layout()
      win?.webContents.executeJavaScript('window.chime()').catch(() => {})
    },
    destroy() { if (win && !win.isDestroyed()) win.destroy() }
  }
}

// Kutu sayfası: metinler textContent ile yazılır (HTML olarak yorumlanmaz)
const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>
  html,body{margin:0;background:transparent;overflow:hidden;font-family:"Segoe UI",system-ui,sans-serif;user-select:none}
  #list{display:flex;flex-direction:column;gap:${GAP}px}
  .t{position:relative;box-sizing:border-box;height:${ITEM}px;display:flex;align-items:center;gap:12px;padding:12px 34px 12px 12px;
     border-radius:14px;background:linear-gradient(180deg,#2a2622,#1f1c19);border:1px solid rgba(255,236,210,.12);
     color:#f3ece2;cursor:pointer;overflow:hidden;animation:in .28s cubic-bezier(.2,.8,.2,1)}
  .t:hover{border-color:rgba(232,170,92,.55)}
  .t.out{animation:out .25s ease forwards}
  .a{width:48px;height:48px;border-radius:50%;object-fit:cover;flex:none;background:#3a342e}
  .x{min-width:0;flex:1}
  .h{font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .b{margin-top:2px;font-size:12.5px;line-height:1.35;color:#c9bfb2;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
  .c{position:absolute;top:6px;right:8px;width:20px;height:20px;border:0;border-radius:6px;background:transparent;color:#a89c8e;font-size:15px;line-height:20px;cursor:pointer}
  .c:hover{background:rgba(255,255,255,.08);color:#fff}
  .p{position:absolute;left:0;bottom:0;height:2px;background:#e8aa5c;opacity:.7;width:100%;transform-origin:left}
  @keyframes in{from{transform:translateY(24px);opacity:0}to{transform:none;opacity:1}}
  @keyframes out{to{transform:translateX(40px);opacity:0}}
</style></head><body><div id="list"></div><script>
  var timers = {}, shown = {};
  function send(kind, id){ console.log('rafta-toast:' + kind + ':' + id) }
  function leave(el, id, kind){ if (el.dataset.gone) return; el.dataset.gone = 1; el.classList.add('out'); setTimeout(function(){ send(kind, id) }, kind === 'click' ? 0 : 240) }
  function arm(el, id, ms){
    var left = ms, start = Date.now(), bar = el.querySelector('.p');
    function run(){ start = Date.now(); bar.style.transition = 'transform ' + left + 'ms linear'; bar.style.transform = 'scaleX(0)'; timers[id] = setTimeout(function(){ leave(el, id, 'done') }, left) }
    el.onmouseenter = function(){ clearTimeout(timers[id]); left -= Date.now() - start; var w = getComputedStyle(bar).transform; bar.style.transition = 'none'; bar.style.transform = w }
    el.onmouseleave = function(){ run() };
    requestAnimationFrame(function(){ requestAnimationFrame(run) })
  }
  window.render = function(items){
    var list = document.getElementById('list'), keep = {};
    items.forEach(function(it){ keep[it.id] = 1 });
    Array.prototype.slice.call(list.children).forEach(function(el){ if (!keep[el.dataset.id]) { clearTimeout(timers[el.dataset.id]); el.remove() } });
    items.forEach(function(it){
      if (shown[it.id] && list.querySelector('[data-id="' + it.id + '"]')) return;
      shown[it.id] = 1;
      var el = document.createElement('div'); el.className = 't'; el.dataset.id = it.id;
      var img = document.createElement('img'); img.className = 'a'; img.src = it.avatar; img.onerror = function(){ img.style.visibility = 'hidden' };
      var x = document.createElement('div'); x.className = 'x';
      var h = document.createElement('div'); h.className = 'h'; h.textContent = it.title;
      var b = document.createElement('div'); b.className = 'b'; b.textContent = it.body;
      var c = document.createElement('button'); c.className = 'c'; c.textContent = '\\u00d7';
      var p = document.createElement('div'); p.className = 'p';
      c.onclick = function(e){ e.stopPropagation(); leave(el, it.id, 'done') };
      el.onclick = function(){ leave(el, it.id, 'click') };
      x.appendChild(h); x.appendChild(b); el.appendChild(img); el.appendChild(x); el.appendChild(c); el.appendChild(p);
      list.appendChild(el);
      arm(el, it.id, it.duration * 1000);
    });
  };
  // Kısa, yumuşak iki notalı ses (dosya gerektirmez)
  var ctx = null;
  window.chime = function(){
    try {
      ctx = ctx || new AudioContext();
      var t = ctx.currentTime;
      [[880, 0], [1318.5, 0.09]].forEach(function(f){
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = f[0];
        g.gain.setValueAtTime(0.0001, t + f[1]); g.gain.exponentialRampToValueAtTime(0.12, t + f[1] + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + f[1] + 0.35);
        o.connect(g); g.connect(ctx.destination); o.start(t + f[1]); o.stop(t + f[1] + 0.4);
      });
    } catch (e) {}
  };
</script></body></html>`
