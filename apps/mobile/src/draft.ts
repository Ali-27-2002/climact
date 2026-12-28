import type { Storage, Submission } from './storage';

/**
 * Writes each change at once. While one write runs, only the newest state waits behind it, so a slow phone does not fall
 * behind the person typing, and an older state never overwrites a newer one.
 */
export function draftKeeper(storage: Storage, person: string, first: Submission) {
  let latest = first;
  let waiting = false;
  let closed = false;
  let running: Promise<void> | undefined;
  async function write() {
    try {
      while (waiting) {
        waiting = false;
        await storage.saveDraft(person, latest).catch((error) => {
          waiting = true; // goes along with the next attempt
          throw error;
        });
      }
    } finally {
      running = undefined;
    }
  }
  return {
    first,
    /** Fails if the phone could not store it. */
    save(change: Partial<Pick<Submission, 'site' | 'answers'>>) {
      if (closed) return Promise.resolve();
      latest = { ...latest, ...change };
      waiting = true;
      return (running ??= write());
    },
    /** Waits for the last write. A location that arrives later is not taken: the draft may be open again, with newer answers. */
    async close() {
      closed = true;
      await running?.catch(() => {});
    },
  };
}
export type DraftKeeper = ReturnType<typeof draftKeeper>;
