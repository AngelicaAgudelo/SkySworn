/** Same variable as the backend flag (exposed through Vite's envPrefix); off unless "true". */
export function isStatusSimulatorEnabled(): boolean {
  return import.meta.env.STATUS_SIMULATOR_ENABLED === 'true';
}
