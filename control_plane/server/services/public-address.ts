export type PublicAddressProbe = { ok: boolean, saw?: string }

const TIMEOUT_MS = 10_000

/** Any answer below 500 over valid HTTPS counts: the edge and the app were both reached. */
export async function probePublicAddress(
  hostname: string,
  options: { fetchImpl?: typeof fetch, timeoutMs?: number } = {},
): Promise<PublicAddressProbe> {
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS
  try {
    const response = await (options.fetchImpl ?? fetch)(`https://${hostname}/api/health`, {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    })
    await response.body?.cancel().catch(() => undefined)
    return response.status < 500 ? { ok: true } : { ok: false, saw: `HTTP ${response.status}` }
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      return { ok: false, saw: `no answer in ${Math.round(timeoutMs / 1000)} seconds` }
    }
    // Only the error code (ECONNREFUSED, CERT_HAS_EXPIRED): messages can hold addresses.
    const code = String((error as { cause?: { code?: unknown } } | null)?.cause?.code || '')
    return { ok: false, saw: /^[A-Z][A-Z0-9_]{2,60}$/.test(code) ? `connection failed (${code})` : 'connection failed' }
  }
}
