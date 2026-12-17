import { RDSDataClient } from '@aws-sdk/client-rds-data';

/** Only retry an explicit paused-database rejection, never an uncertain write. */
export function createDataApiClient() {
  const client = new RDSDataClient({ maxAttempts: 1 });
  client.middlewareStack.add(next => async args => {
    for (let attempt = 0; ; attempt++) {
      try { return await next(args); }
      catch (error) {
        if ((error as { name?: string }).name !== 'DatabaseResumingException' || attempt >= 10) throw error;
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
    }
  }, { step: 'initialize', name: 'resumePausedDatabase' });
  return client;
}
