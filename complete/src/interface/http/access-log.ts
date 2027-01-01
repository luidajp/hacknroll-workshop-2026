import type { IncomingMessage, ServerResponse } from "node:http";

// LTSV, readable by alp: `alp ltsv --file access.log`.
export function logAccess(req: IncomingMessage, res: ServerResponse) {
  const start = process.hrtime.bigint();
  const socket = req.socket;
  const sentBefore = socket.bytesWritten;
  res.on("close", () => {
    const seconds = (Number(process.hrtime.bigint() - start) / 1e9).toFixed(3);
    const fields = {
      time: new Date().toISOString(),
      method: req.method,
      uri: req.url,
      status: res.statusCode,
      // Includes headers; chose socket bytes over wrapping res.write to keep this file small.
      size: socket.bytesWritten - sentBefore,
      reqtime: seconds,
      apptime: seconds,
    };
    process.stdout.write(
      `${Object.entries(fields)
        .map(([k, v]) => `${k}:${v}`)
        .join("\t")}\n`,
    );
  });
}
