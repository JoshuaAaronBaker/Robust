import streaming from '@opennextjs/aws/overrides/wrappers/aws-lambda-streaming.js';
import { ReadableStream } from 'node:stream/web';
import { timingSafeEqual } from 'node:crypto';
import type { Wrapper } from '@opennextjs/aws/types/overrides.js';

export default {
  name: 'robust-cloudfront', supportStreaming: true,
  wrapper: async (handler, converter) => streaming.wrapper(async (event, options) => {
    const provided = Buffer.from(event.headers['x-robust-origin'] ?? '');
    const expected = Buffer.from(process.env.ROBUST_ORIGIN_SECRET ?? '');
    if (!expected.length || provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
      options?.streamCreator?.writeHeaders({ statusCode: 403, headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' }, cookies: [] }).end('Forbidden');
      return { type: 'core', statusCode: 403, isBase64Encoded: false,
        headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' },
        body: new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('Forbidden')); controller.close(); } }),
      };
    }
    delete event.headers['x-robust-origin'];
    // Function URL origin host differs from the public URL. Server Actions must see the public host.
    const host = new URL(process.env.AUTH_URL!).host;
    event.headers['host'] = host;
    event.headers['x-forwarded-host'] = host;
    event.headers['x-forwarded-proto'] = 'https';
    return handler(event, options);
  }, converter),
} satisfies Wrapper;
