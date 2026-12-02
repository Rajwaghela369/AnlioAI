export async function register() {
  // NEXT_RUNTIME is set by Next.js itself, not our config, so it is read directly.
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('./instrumentation-node');
  }
}
