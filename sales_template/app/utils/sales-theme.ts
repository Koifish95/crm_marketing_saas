/**
 * Sales UI themes (UI-1). Pine is the default for everyone; Charcoal is the
 * opt-in dark theme. The choice lives on the person's device only.
 *
 * The attribute is written by an inline script before first paint, so a
 * stored Charcoal choice never flashes Pine. With no stored choice, no
 * storage, or no JavaScript, the page stays Pine (the CSS default on :root).
 */

export const SALES_THEMES = ['pine', 'charcoal'] as const
export type SalesTheme = typeof SALES_THEMES[number]

export const SALES_THEME_DEFAULT: SalesTheme = 'pine'
export const SALES_THEME_STORAGE_KEY = 'sales-theme'
export const SALES_THEME_ATTRIBUTE = 'data-sales-theme'

export const SALES_THEME_LABELS: Record<SalesTheme, string> = {
  pine: 'Pine',
  charcoal: 'Charcoal',
}

export function normalizeSalesTheme(value: unknown): SalesTheme {
  return value === 'charcoal' ? 'charcoal' : SALES_THEME_DEFAULT
}

/**
 * Runs inline in <head>. Must not throw: storage can be missing, blocked, or
 * throw on access (private mode, disabled cookies).
 */
export const salesThemeBootScript = `(function(){var t='${SALES_THEME_DEFAULT}';try{var s=window.localStorage.getItem('${SALES_THEME_STORAGE_KEY}');if(s==='charcoal'){t=s}}catch(e){}var d=document.documentElement;d.setAttribute('${SALES_THEME_ATTRIBUTE}',t);d.style.colorScheme=t==='charcoal'?'dark':'light'})()`

export function readStoredSalesTheme(storage: Pick<Storage, 'getItem'> | undefined): SalesTheme {
  try {
    return normalizeSalesTheme(storage?.getItem(SALES_THEME_STORAGE_KEY))
  } catch {
    return SALES_THEME_DEFAULT
  }
}

/** Returns false when the choice could not be saved (it still applies to this page). */
export function writeStoredSalesTheme(storage: Pick<Storage, 'setItem'> | undefined, theme: SalesTheme) {
  try {
    if (!storage) {
      return false
    }
    storage.setItem(SALES_THEME_STORAGE_KEY, theme)
    return true
  } catch {
    return false
  }
}

export function applySalesTheme(root: { setAttribute: (name: string, value: string) => void, style: { colorScheme: string } }, theme: SalesTheme) {
  root.setAttribute(SALES_THEME_ATTRIBUTE, theme)
  root.style.colorScheme = theme === 'charcoal' ? 'dark' : 'light'
}
