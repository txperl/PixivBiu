export type WriteOutcome<V, E> = { data: V | null; error: E | null };

interface Options<V, E> {
    write: (key: string, value: string) => Promise<WriteOutcome<V, E>>;
    onSaved: (key: string, value: string, view: V) => void;
    // `error` is null when the request itself threw (e.g. the server is unreachable).
    onFailed: (key: string, value: string, error: E | null) => void;
    onBusy: (keys: ReadonlySet<string>) => void;
}

// Auto-saved settings write one key per request, one request at a time, so a
// response can never land out of order and every error belongs to the key that
// was sent. While a write runs, only the latest value per key waits; a failure
// is reported and the queue moves on to the next key.
export function createConfigWriter<V, E>({ write, onSaved, onFailed, onBusy }: Options<V, E>) {
    const queue = new Map<string, string>();
    let inflight: { key: string; value: string } | undefined;
    let running = false;

    const emitBusy = () => {
        const keys = new Set(queue.keys());
        if (inflight) keys.add(inflight.key);
        onBusy(keys);
    };

    const run = async () => {
        running = true;
        while (queue.size > 0) {
            const [key, value] = queue.entries().next().value as [string, string];
            queue.delete(key);
            inflight = { key, value };
            emitBusy();
            let outcome: WriteOutcome<V, E> | undefined;
            try {
                outcome = await write(key, value);
            } catch {
                outcome = undefined;
            }
            inflight = undefined;
            if (outcome?.data) onSaved(key, value, outcome.data);
            else onFailed(key, value, outcome?.error ?? null);
        }
        running = false;
        emitBusy();
    };

    return {
        enqueue(key: string, value: string) {
            // Already on its way with this exact value (Enter, then blur).
            if (queue.get(key) === value) return;
            if (!queue.has(key) && inflight?.key === key && inflight.value === value) return;
            queue.set(key, value);
            if (running) emitBusy();
            else void run();
        },
        isBusy(key: string) {
            return queue.has(key) || inflight?.key === key;
        },
    };
}
