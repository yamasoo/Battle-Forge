import { describe, expect, it, vi } from 'vitest';
import { installApiTimeouts, timeoutForApiUrl } from '../src/studio/apiTimeout';

describe('Studio API timeouts', () => {
  it('applies only to local ./api calls, with longer limits for generation', () => {
    expect(timeoutForApiUrl('https://example.com/x')).toBeNull();
    expect(timeoutForApiUrl('./api/health')).toBe(30_000);
    expect(timeoutForApiUrl('./api/integrations/comfy-generate')).toBe(20 * 60_000);
    expect(timeoutForApiUrl('./api/ai/llm-complete')).toBe(3 * 60_000);
  });

  it('aborts a hung request and leaves caller-provided signals alone', async () => {
    vi.useFakeTimers();
    const seen: Array<AbortSignal | undefined> = [];
    const target = {
      fetch: (_: RequestInfo | URL, init?: RequestInit) => {
        seen.push(init?.signal ?? undefined);
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
        });
      },
    } as unknown as typeof globalThis;
    installApiTimeouts(target);
    const p = target.fetch('./api/health');
    vi.advanceTimersByTime(30_001);
    await expect(p).rejects.toThrow(/逾時/);
    const own = new AbortController();
    void target.fetch('./api/health', { signal: own.signal });
    expect(seen[1]).toBe(own.signal);
    vi.useRealTimers();
  });
});
