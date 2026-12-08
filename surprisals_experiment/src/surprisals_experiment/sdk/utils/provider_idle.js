// OpenRouter SSE comments keep sockets alive without producing provider data events.
import { openAICompletionsApi, AssistantMessageEventStream } from '@earendil-works/pi-ai/compat';

const { streamSimple } = openAICompletionsApi();

export function streamWithDataTimeout(model, context, options = {}, idleMs = 300_000) {
    const controller = new AbortController();
    let timedOut = false;
    let timer;
    const reset = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, idleMs);
    };
    // Keep user cancellation distinct from this retryable infrastructure timeout.
    const signal = options.signal
        ? AbortSignal.any([options.signal, controller.signal])
        : controller.signal;
    const source = streamSimple(model, context, {
        ...options,
        signal,
        onProviderStreamEvent(data, model) {
            reset();
            return options.onProviderStreamEvent?.(data, model);
        },
    });
    const output = new AssistantMessageEventStream();
    reset();
    void (async () => {
        try {
            for await (const event of source) {
                if (event.type === 'error' && timedOut && !options.signal?.aborted) {
                    event.reason = 'error';
                    event.error.stopReason = 'error';
                    event.error.errorMessage = `Provider data event timeout after ${idleMs} ms`;
                }
                output.push(event);
            }
        } finally {
            clearTimeout(timer);
            output.end();
        }
    })();
    return output;
}

export default function (pi) {
    pi.registerProvider('openrouter', {
        api: 'openai-completions',
        streamSimple: streamWithDataTimeout,
    });
}
