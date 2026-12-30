export async function readEvents(stream, onEvent) {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) return
      buffer = (buffer + decoder.decode(value, { stream: true })).replaceAll('\r\n', '\n')
      if (buffer.length > 262144) throw new Error('Oversized event')
      let end
      while ((end = buffer.indexOf('\n\n')) !== -1) {
        const event = buffer.slice(0, end)
        buffer = buffer.slice(end + 2)
        const data = event.split('\n').filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).trimStart()).join('\n')
        if (data) onEvent(JSON.parse(data))
      }
    }
  } finally {
    await reader.cancel()
  }
}

export function subscribe(url, getToken, onEvent) {
  const controller = new AbortController()
  const { signal } = controller
  let timer
  let delay = 1000
  async function connect() {
    try {
      const token = await getToken()
      if (!token || signal.aborted) return
      const response = await fetch(url, { headers: { Authorization: 'Bearer ' + token }, signal })
      if (response.status === 403) return
      if (!response.ok || !response.headers.get('content-type')?.startsWith('text/event-stream')) {
        throw new Error('Stream unavailable')
      }
      await readEvents(response.body, data => {
        delay = 1000
        if (!signal.aborted) onEvent(data)
      })
      delay = 1000
    } catch {
      if (signal.aborted) return
    }
    if (!signal.aborted) timer = setTimeout(connect, delay + Math.random() * 500)
    delay = Math.min(delay * 2, 30000)
  }
  connect()
  return () => { clearTimeout(timer); controller.abort() }
}
