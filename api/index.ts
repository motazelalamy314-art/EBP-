import type { IncomingMessage, ServerResponse } from 'node:http';
import app from '../server.ts';

export default function handler(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  return new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };

    res.once('finish', done);
    res.once('close', done);

    try {
      if (req.url && !req.url.startsWith('/')) {
        req.url = `/${req.url}`;
      }

      const maybePromise = app(
        req as unknown as Parameters<typeof app>[0],
        res as unknown as Parameters<typeof app>[1]
      ) as unknown;

      if (
        maybePromise &&
        typeof (maybePromise as Promise<unknown>).catch === 'function'
      ) {
        (maybePromise as Promise<unknown>).catch((err: unknown) => {
          const errObj = err as { message?: string; stack?: string } | undefined;
          if (!res.headersSent) {
            res.statusCode = 502;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(
              JSON.stringify({
                ok: false,
                error: errObj?.message || 'Transcript extraction failed',
                stack:
                  process.env.NODE_ENV !== 'production'
                    ? errObj?.stack
                    : undefined,
              })
            );
          }
          done();
        });
      }
    } catch (err: unknown) {
      const errObj = err as { message?: string; stack?: string } | undefined;
      if (!res.headersSent) {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            ok: false,
            error: errObj?.message || 'Transcript extraction failed',
            stack:
              process.env.NODE_ENV !== 'production'
                ? errObj?.stack
                : undefined,
          })
        );
      }
      done();
    }
  });
}
