/** Tema claro u oscuro. "sistema" sigue la preferencia del dispositivo. */
export type ThemeChoice = 'sistema' | 'claro' | 'oscuro'
const KEY = 'tema'
const media = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null

export function themeChoice(): ThemeChoice {
  const v = localStorage.getItem(KEY)
  return v === 'claro' || v === 'oscuro' ? v : 'sistema'
}

export function applyTheme(choice: ThemeChoice = themeChoice()) {
  const dark = choice === 'oscuro' || (choice === 'sistema' && !!media?.matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#000000' : '#F4F0E8')
}

export function setThemeChoice(choice: ThemeChoice) {
  if (choice === 'sistema') localStorage.removeItem(KEY)
  else localStorage.setItem(KEY, choice)
  applyTheme(choice)
}

media?.addEventListener('change', () => { if (themeChoice() === 'sistema') applyTheme() })
