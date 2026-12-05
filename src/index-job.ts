let running = false;

export function startIndexJob<T>(job: () => Promise<T>): Promise<T> | undefined {
  if (running) {
    return undefined;
  }

  running = true;
  return Promise.resolve().then(job).finally(() => {
    running = false;
  });
}
