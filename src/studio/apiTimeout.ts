/**
 * Gives every Studio call to its own local server (`./api/...`) a time limit, so a hung
 * ComfyUI, LLM or integration service shows an error instead of a button that spins forever.
 * Calls that pass their own `signal` are left alone.
 */

const DEFAULT_TIMEOUT_MS = 30_000;

/** Long-running endpoints: the server itself waits on ComfyUI / the LLM for minutes. */
const LONG_TIMEOUTS: Array<[RegExp, number]> = [
  [/\/api\/integrations\/comfy-(generate|bgm-generate)/, 20 * 60_000],
  [/\/api\/ai\/llm-complete/, 3 * 60_000],
  [/\/api\/llm\/test/, 60_000],
  [/\/api\/export\//, 5 * 60_000],
  [/\/api\/shared-assets\/(upload|batch-upload)/, 5 * 60_000],
  [/\/api\/integrations\/(cs-context|ns-book-context)/, 90_000],
];

export function timeoutForApiUrl(url: string): number | null {
  if (!/(^|\/)api\//.test(url)) return null;
  for (const [re, ms] of LONG_TIMEOUTS) if (re.test(url)) return ms;
  return DEFAULT_TIMEOUT_MS;
}

export function installApiTimeouts(target: typeof globalThis = globalThis): void {
  const original = target.fetch?.bind(target);
  if (!original || (original as { __bfTimeout?: boolean }).__bfTimeout) return;
  const wrapped = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const ms = timeoutForApiUrl(url);
    if (ms === null || init?.signal || typeof AbortController === 'undefined') return original(input, init);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new DOMException(`本機工坊 API 逾時（${Math.round(ms / 1000)} 秒無回應）`, 'TimeoutError')), ms);
    return original(input, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer));
  }) as typeof fetch;
  (wrapped as { __bfTimeout?: boolean }).__bfTimeout = true;
  target.fetch = wrapped;
}
