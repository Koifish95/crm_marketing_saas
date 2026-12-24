export function marketingHealthBody(env: NodeJS.Dict<string | undefined> = process.env) {
  const releaseId = (env.RELEASE_ID || 'dev').trim() || 'dev'
  return { ok: true as const, releaseId }
}
