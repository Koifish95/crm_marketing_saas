import { canonicalHref } from '~~/shared/site'

export function usePageMeta(title: string, description: string) {
  const config = useRuntimeConfig()
  const route = useRoute()
  const canonical = canonicalHref(String(config.public.siteUrl), route.path)
  const fullTitle = route.path === '/' ? title : `${title} · Nuxxion`

  useSeoMeta({
    title: fullTitle,
    description,
    ogTitle: fullTitle,
    ogDescription: description,
    ogType: 'website',
    ogUrl: canonical,
    twitterCard: 'summary_large_image',
  })
  useHead({
    link: [{ rel: 'canonical', href: canonical }],
  })
}
