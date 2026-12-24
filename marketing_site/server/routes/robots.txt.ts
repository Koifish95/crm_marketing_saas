import { robotsTxt } from '~~/shared/site'

export default defineEventHandler((event) => {
  const config = useRuntimeConfig()
  setHeader(event, 'content-type', 'text/plain; charset=utf-8')
  return robotsTxt(String(config.public.siteUrl))
})
