export type Box = { type: string; x: number; y: number; w: number; h: number };
type Answer = { size: number; boxes: Box[] };

/** The vehicle finder in public/yolo, running beside the page so the page stays smooth. */
export function startDetector(onProgress: (part: number) => void) {
  const worker = new Worker('/yolo/worker.js', { type: 'module' });
  const waiting = new Map<number, { resolve: (a: Answer) => void; reject: (e: Error) => void }>();
  let last = 0;
  let broken: Error | null = null;
  worker.onmessage = ({ data }) => {
    if (data.progress !== undefined) return onProgress(data.progress);
    const w = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error) w?.reject(new Error(data.error));
    else w?.resolve(data);
  };
  worker.onerror = () => {
    broken = new Error('The vehicle finder did not start.');
    waiting.forEach((w) => w.reject(broken!));
    waiting.clear();
  };
  const ask = (pixels?: Uint8ClampedArray) => new Promise<Answer>((resolve, reject) => {
    if (broken) return reject(broken);
    waiting.set(++last, { resolve, reject });
    worker.postMessage({ id: last, pixels }, pixels ? [pixels.buffer] : []);
  });
  return {
    /** Loads the model and gives the picture size it takes. */
    load: async () => (await ask()).size,
    /** Finds the vehicles in one size x size RGBA picture. The pixels move to the worker. */
    detect: async (pixels: Uint8ClampedArray) => (await ask(pixels)).boxes,
    stop: () => worker.terminate(),
  };
}
