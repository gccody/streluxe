export class ConnectionTimeout extends Error {
  constructor() {
    super("Streluxe is taking too long to answer. Check your connection, then try again.");
  }
}

/** Stop waiting even for work that can't be cancelled, such as reading the keychain. */
export async function withDeadline<T>(run: (signal: AbortSignal) => Promise<T>, ms = 20_000): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ConnectionTimeout()), ms);
  });
  try {
    return await Promise.race([run(controller.signal), timeout]);
  } catch (error) {
    controller.abort();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
