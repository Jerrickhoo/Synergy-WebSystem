// GET /api/events: a Server-Sent Events stream that tells a signed-in tab
// the workspace changed, so it fetches /api/state only when there is
// something new instead of asking every 1.5 seconds. The stream carries the
// new revision only, never workspace data; /api/state still decides what this
// person may see, and answers "unchanged" when their view is the same.
//
//   event: ready    data: <revision>   on connect (fetch once to catch up)
//   event: change   data: <revision>   after a save (several within
//                                      `coalesceMs` are sent as one)
//   : keep-alive                       every `heartbeatMs`, so proxies such
//                                      as Cloudflare keep the stream open
//
// The tab signs in with its usual `Authorization: Bearer` header (the browser
// reads the stream with fetch, so the token never goes in a URL). A signed-out
// or expired session ends the stream; the tab's next /api/state answers 401.
export function createEventStreams(
  workspace,
  {
    heartbeatMs = 25000,
    coalesceMs = 30,
    perSession = 6,
    limit = 1000,
    log = console,
  } = {},
) {
  const streams = new Set();
  let pending = null;

  function broadcast() {
    pending = null;
    const revision = workspace.revision();
    for (const stream of streams) {
      if (!stream.valid()) stream.end();
      else stream.write(`event: change\ndata: ${revision}\n\n`);
    }
  }
  const unsubscribe = workspace.subscribe(() => {
    if (streams.size && !pending) pending = setTimeout(broadcast, coalesceMs);
  });
  const heartbeat = setInterval(() => {
    for (const stream of streams)
      if (!stream.valid()) stream.end();
      else stream.write(": keep-alive\n\n");
  }, heartbeatMs);
  heartbeat.unref();

  function open(req, res, token) {
    const refuse = (status, error) => {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify({ error }));
    };
    let accountId;
    try {
      accountId = workspace.session(token);
    } catch (error) {
      return refuse(error.status || 401, error.message);
    }
    const mine = [...streams].filter((stream) => stream.token === token);
    if (mine.length >= perSession || streams.size >= limit)
      return refuse(429, "Too many open update streams. Close a tab.");
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      // no-transform: proxies must not buffer or compress the stream.
      "Cache-Control": "no-store, no-transform",
      "X-Content-Type-Options": "nosniff",
      "X-Accel-Buffering": "no",
    });
    const stream = {
      token,
      accountId,
      write: (text) => res.write(text),
      valid() {
        try {
          return workspace.session(token) === accountId;
        } catch {
          return false;
        }
      },
      end() {
        if (!streams.delete(stream)) return;
        res.end();
      },
    };
    streams.add(stream);
    res.write(`retry: 5000\nevent: ready\ndata: ${workspace.revision()}\n\n`);
    const close = () => streams.delete(stream);
    req.once("close", close);
    res.once("error", (error) => {
      close();
      log.warn?.("event_stream_error", error.message);
    });
  }

  return {
    open,
    get size() {
      return streams.size;
    },
    // Ends every stream, so a server can close without waiting for them.
    close() {
      clearTimeout(pending);
      clearInterval(heartbeat);
      unsubscribe();
      for (const stream of [...streams]) stream.end();
    },
  };
}
