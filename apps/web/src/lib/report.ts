let sent = 0;

/** Tells the server about an error in the browser. At most five per page load, so a loop cannot flood the log. */
export function reportProblem(error: unknown) {
  if (sent++ >= 5) return;
  const { name, message } = error instanceof Error ? error : { name: typeof error, message: '' };
  navigator.sendBeacon('/api/browser-error', JSON.stringify({ name, message: message.slice(0, 1000), path: location.pathname }));
}
