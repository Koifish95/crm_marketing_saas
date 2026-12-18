/**
 * The last filtered Leads list this tab showed, so a lead's Back link returns
 * to the same results. Opening a lead directly falls back to /leads.
 */
export function useLeadListPath() {
  return useState<string>('sales-leads-list-path', () => '/leads')
}
