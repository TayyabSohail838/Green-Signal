// Finds vehicles in the visitor's own browser. The videos never leave the computer.
import { createDetector } from './yolo.js';

const here = (file) => new URL(file, import.meta.url).href;

/** Downloads the model and says how far it is, from 0 to 1. */
async function download(file) {
  const r = await fetch(here(file));
  if (!r.ok) throw new Error(`${file}: ${r.status}`);
  const total = Number(r.headers.get('content-length')), parts = [], reader = r.body.getReader();
  for (let got = 0; ;) {
    const { done, value } = await reader.read();
    if (done) return new Uint8Array(await new Blob(parts).arrayBuffer());
    parts.push(value); got += value.length;
    if (total) postMessage({ progress: Math.min(1, got / total) });
  }
}

async function load() {
  const ort = await import(here('ort.wasm.min.mjs'));
  ort.env.wasm.wasmPaths = here('./');
  // More than one thread needs the headers in next.config.ts. Two cores are left for the page and the videos.
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(6, Math.max(1, (navigator.hardwareConcurrency ?? 4) - 2)) : 1;
  const model = await (await fetch(here('model.json'))).json();
  const session = await ort.InferenceSession.create(await download(model.file), { executionProviders: ['wasm'] });
  return { size: model.size, detect: createDetector(ort, session, model) };
}

// The page sends one message at a time. Without pixels it only wants the model to be ready.
let loading;
self.onmessage = async ({ data: { id, pixels } }) => {
  try {
    const { size, detect } = await (loading ??= load().catch((e) => { loading = null; throw e; }));
    postMessage({ id, size, boxes: pixels ? await detect(pixels) : [] });
  } catch (e) { postMessage({ id, error: String(e?.message ?? e) }); }
};
