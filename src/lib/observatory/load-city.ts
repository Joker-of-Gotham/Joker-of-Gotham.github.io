import type { CityData } from './city-blueprint';

/** Abort superseded cold starts. Buffers are transferred, never cloned or
 * fetched as a large model. A restrictive worker policy can use the same bake. */
export async function loadCity(signal: AbortSignal): Promise<CityData> {
  try {
    return await new Promise<CityData>((resolve, reject) => {
      signal.throwIfAborted();
      const worker = new Worker(new URL('./city.worker.ts', import.meta.url), { type: 'module' });
      const cleanup = () => {
        worker.terminate();
        signal.removeEventListener('abort', cancel);
      };
      const cancel = () => { cleanup(); reject(signal.reason); };
      signal.addEventListener('abort', cancel, { once: true });
      worker.onmessage = (event: MessageEvent<CityData>) => { cleanup(); resolve(event.data); };
      worker.onerror = worker.onmessageerror = () => { cleanup(); reject(new Error('City worker unavailable')); };
    });
  } catch {
    signal.throwIfAborted();
    const { bakeCity } = await import('./city-blueprint');
    signal.throwIfAborted();
    return bakeCity();
  }
}
