const directory = 'sdmc:/switch/nx-eafc-saveeditor/';
const events: string[] = [];

export function logStartup(message: string) {
  events.push(message);

  try {
    Switch.mkdirSync(directory);
    Switch.writeFileSync(directory + 'startup.log', events.join('\n') + '\n');
  } catch {
    // Keep the editor usable when the SD card cannot store a diagnostic log.
  }
}

function reportFailure(error: unknown) {
  logStartup(error instanceof Error ? error.message + '\n' + error.stack : String(error));
}

logStartup('nx.js started');

addEventListener('error', (event) => reportFailure(event.error ?? event.message));

addEventListener('unhandledrejection', (event) => reportFailure(event.reason));
