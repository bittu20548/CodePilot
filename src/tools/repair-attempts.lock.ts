const projectLocks = new Map<string, Promise<void>>();

export async function withRepairAttemptsLock<T>(
  project: string,
  operation: () => Promise<T>
): Promise<T> {
  const previous = projectLocks.get(project) ?? Promise.resolve();

  let release!: () => void;

  const current = new Promise<void>((resolve) => {
    release = resolve;
  });

  const queued = previous.then(() => current);
  projectLocks.set(project, queued);

  await previous;

  try {
    return await operation();
  } finally {
    release();

    if (projectLocks.get(project) === queued) {
      projectLocks.delete(project);
    }
  }
}
