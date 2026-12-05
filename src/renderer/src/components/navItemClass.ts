/** Kenar çubuğu bağlantısı (bildirim düğmesi de aynı görünümü kullanır) */
export const navItemClass = (active: boolean) =>
  `nav-item flex w-full items-center gap-3 rounded-xl px-3 py-2 text-[13.5px] transition ${
    active ? 'active bg-accent/12 font-medium text-text [&_svg]:text-accent' : 'text-muted hover:bg-panel-2/70 hover:text-text'
  }`
