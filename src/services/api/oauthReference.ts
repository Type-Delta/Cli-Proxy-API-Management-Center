import { apiClient } from './client';
import { createEventParser } from './liveRequests';

export type OAuthReferenceCaptureEvent = {
  status: 'running' | 'complete' | 'error';
  message: string;
};

export type OAuthReferenceProvider = 'claude' | 'antigravity';

export const oauthReferenceApi = {
  streamCapture: async (
    provider: OAuthReferenceProvider,
    signal: AbortSignal,
    onEvent: (event: OAuthReferenceCaptureEvent) => void
  ): Promise<void> => {
    const response = await apiClient.postRaw(
      `/${provider}-reference/capture`,
      {},
      {
        adapter: 'fetch',
        responseType: 'stream',
        headers: { Accept: 'text/event-stream' },
        timeout: 0,
        signal,
      }
    );
    const reader = (response.data as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    const parse = createEventParser((data) => {
      try {
        const event = JSON.parse(data) as Partial<OAuthReferenceCaptureEvent>;
        if (
          (event.status === 'running' || event.status === 'complete' || event.status === 'error') &&
          typeof event.message === 'string'
        ) {
          onEvent({ status: event.status, message: event.message });
        }
      } catch {
        // Ignore malformed progress frames. The stream remains useful if a proxy damages one frame.
      }
    });
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        parse(decoder.decode(value, { stream: true }));
      }
    } finally {
      reader.releaseLock();
    }
  },
};
