// Each process delivers only to its own sockets. Persisted chat history is authoritative.
const clients = new Map();
let count = 0;

function write(res, data) {
    try {
        if (!res.destroyed && !res.writableEnded && res.write(data)) return;
    } catch {
        // Drop failed and backpressured sockets instead of accumulating data.
    }
    res.destroy();
}

export function subscribe(req, res) {
    const { userId, expiresAt } = req.identity;
    if (userId !== req.params.userId) return res.sendStatus(403);
    const lifetime = Math.min(expiresAt - Date.now(), 5 * 60_000);
    if (!Number.isFinite(lifetime) || lifetime <= 0) return res.sendStatus(401);
    const streams = clients.get(userId) ?? new Set();
    if (streams.size >= 5 || count >= 1000) return res.sendStatus(429);

    res.set({
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'private, no-store, no-transform',
        'X-Accel-Buffering': 'no',
    });
    clients.set(userId, streams);
    streams.add(res);
    count++;
    const heartbeat = setInterval(() => write(res, ': ping\n\n'), 15_000);
    const expiry = setTimeout(() => res.end(), lifetime);
    function close() {
        if (!streams.delete(res)) return;
        clearInterval(heartbeat);
        clearTimeout(expiry);
        count--;
        if (!streams.size) clients.delete(userId);
    }
    res.once('error', () => { close(); res.destroy(); });
    res.once('close', close);
    res.once('finish', close);
    write(res, ': connected\n\n');
}

export function deliver(userId, event) {
    const data = 'data: ' + JSON.stringify(event) + '\n\n';
    for (const res of clients.get(userId) ?? []) write(res, data);
}
