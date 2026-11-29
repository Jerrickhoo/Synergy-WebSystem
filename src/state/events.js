// Listens to the server's change stream (GET /api/events, see
// server/events.js) and calls `onChange` whenever the workspace changed, so
// the tab fetches its state only then. Read with fetch rather than
// EventSource so the sign-in token goes in the Authorization header, not the
// URL. Returns a function that closes the stream.
//
// onOpen()        the stream is connected (fetch once to catch up)
// onChange(rev)   something was saved; rev is the new revision
// onClose(error)  the stream ended or failed; the caller reconnects
export function watchChanges(token, { onOpen, onChange, onClose }) {
  const controller = new AbortController();
  let closed = false;
  const finish = (error) => {
    if (closed) return;
    closed = true;
    onClose?.(error);
  };
  (async () => {
    const response = await fetch("/api/events", {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "text/event-stream",
      },
      signal: controller.signal,
      cache: "no-store",
    });
    if (
      !response.ok ||
      !response.body ||
      !response.headers.get("content-type")?.startsWith("text/event-stream")
    )
      throw Object.assign(new Error("Update stream unavailable."), {
        status: response.status,
      });
    const reader = response.body
      .pipeThrough(new TextDecoderStream())
      .getReader();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value.replace(/\r\n?/g, "\n");
      let end;
      // Events are separated by a blank line.
      while ((end = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        let type = "message";
        let data = "";
        for (const line of block.split("\n")) {
          if (line.startsWith("event:")) type = line.slice(6).trim();
          else if (line.startsWith("data:")) data += line.slice(5).trim();
        }
        if (type === "ready") onOpen?.(Number(data));
        else if (type === "change") onChange?.(Number(data));
      }
    }
  })().then(
    () => finish(),
    (error) => finish(controller.signal.aborted ? undefined : error),
  );
  return () => {
    closed = true;
    controller.abort();
  };
}
