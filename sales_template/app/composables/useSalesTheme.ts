import {
  SALES_THEME_ATTRIBUTE,
  SALES_THEME_DEFAULT,
  applySalesTheme,
  normalizeSalesTheme,
  readStoredSalesTheme,
  writeStoredSalesTheme,
  type SalesTheme,
} from '~/utils/sales-theme'

function safeLocalStorage() {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

/**
 * Theme state for Sales controls. The server always renders Pine controls;
 * after mount the state follows what the boot script already put on <html>.
 */
export function useSalesTheme() {
  const theme = useState<SalesTheme>('sales-theme', () => SALES_THEME_DEFAULT)
  const persisted = useState<boolean>('sales-theme-persisted', () => true)

  onMounted(() => {
    const fromDom = document.documentElement.getAttribute(SALES_THEME_ATTRIBUTE)
    theme.value = fromDom ? normalizeSalesTheme(fromDom) : readStoredSalesTheme(safeLocalStorage())
  })

  function setTheme(next: SalesTheme) {
    theme.value = normalizeSalesTheme(next)
    if (!import.meta.client) {
      return
    }
    applySalesTheme(document.documentElement, theme.value)
    persisted.value = writeStoredSalesTheme(safeLocalStorage(), theme.value)
  }

  return {
    theme: readonly(theme),
    persisted: readonly(persisted),
    setTheme,
  }
}
