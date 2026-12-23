/**
 * The Stop button. Everything the engine waits for goes through wait(), so
 * stopping breaks out of whatever search or typing loop is running right now.
 */
export class FillStopped extends Error {
  constructor() {
    super("Stopped by the user");
  }
}

let stopped = false;
let interrupt: (() => void) | null = null;

/** A stop is thrown once; after that, waiting works again so the box can be tidied up. */
function stopError(): FillStopped {
  stopped = false;
  return new FillStopped();
}

/** Ask the running fill to stop. */
export function stopFill() {
  stopped = true;
  interrupt?.();
}

/** Forget a stop that came too late to interrupt anything. */
export function clearStop() {
  stopped = false;
}

export function checkStopped() {
  if (stopped) throw stopError();
}

/** Wait, or throw FillStopped as soon as the user presses Stop. */
export function wait(ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    if (stopped) return reject(stopError());
    const timer = setTimeout(() => {
      interrupt = null;
      resolve();
    }, ms);
    interrupt = () => {
      clearTimeout(timer);
      interrupt = null;
      reject(stopError());
    };
  });
}

/** Run a step; if it's stopped halfway, tidy up what it was doing, then keep stopping. */
export async function tidyIfStopped<T>(step: () => Promise<T>, tidy: () => void | Promise<void>): Promise<T> {
  try {
    return await step();
  } catch (e) {
    if (e instanceof FillStopped) await tidy();
    throw e;
  }
}
