'use client';
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { startDetector, type Box } from '../../lib/detector.ts';
import { createJunction } from '../../lib/signal/junction.mjs';

const NAMES = ['School road', 'Market road', 'Main road', 'Canal road'];
// One real road video from Pakistan for each road.
const SAMPLES = ['/lahore-crossing.mp4', '/lahore-queue.mp4', '/islamabad.mp4', '/karachi.mp4'];
const NAME: Record<string, [string, string]> = { car: ['car', 'cars'], motorbike: ['motorbike', 'motorbikes'], rickshaw: ['rickshaw', 'rickshaws'], qingqi: ['qingqi', 'qingqis'], bus: ['bus', 'buses'], truck: ['truck', 'trucks'], bicycle: ['bicycle', 'bicycles'], donkey_cart: ['donkey cart', 'donkey carts'], ambulance: ['ambulance', 'ambulances'] };
export const WHY: Record<string, string> = { most: 'most vehicles and longest wait', late: 'it had waited too long', empty: 'no vehicles seen', share: 'its share of the green time', ambulance: 'an ambulance goes first' };

export type Counts = Record<string, number>;
type Light = 'red' | 'yellow' | 'green';
export type State = {
  road: number | null; phase: Light; left: number;
  log: { road: number; why: string; green: number; counts: Counts }[];
  roads: { name: string; live: boolean; counts: Counts; area: number; green: number; light: Light }[];
};
type Feed = { video: HTMLVideoElement | null; canvas: HTMLCanvasElement | null; on: boolean; turn: number };

export const list = (c: Counts) => Object.entries(c).filter(([, n]) => n).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${NAME[k][n === 1 ? 0 : 1]}`).join(', ');

export const now = () => performance.now() / 1000;
export const count = (boxes: Box[]) => boxes.reduce<Counts>((c, b) => ({ ...c, [b.type]: (c[b.type] ?? 0) + 1 }), {});

/** Says how far the model is, or that it did not work. */
export function ModelStatus({ ready, part, failed }: { ready: boolean; part: number; failed: boolean }) {
  if (failed) return <p className="problem" role="alert">The vehicle finder did not work in this browser. Check your internet, then reload the page.</p>;
  return ready ? null : <p className="loading">Loading the vehicle finder (about 50 MB): {Math.round(part * 100)}%</p>;
}

/** Draws the picture the model looked at, so the boxes always fit it. */
function draw(canvas: HTMLCanvasElement, full: HTMLCanvasElement, boxes: Box[], r: number) {
  canvas.width = full.width;
  canvas.height = full.height;
  const g = canvas.getContext('2d')!;
  g.drawImage(full, 0, 0);
  g.strokeStyle = '#3ed68d';
  g.lineWidth = (2 * full.width) / 640;
  for (const b of boxes) g.strokeRect(b.x / r, b.y / r, b.w / r, b.h / r);
}

export function Dashboard() {
  const feeds = useRef<Feed[]>(NAMES.map(() => ({ video: null, canvas: null, on: false, turn: 0 })));
  const [state, setState] = useState<State | null>(null);
  const [loaded, setLoaded] = useState(NAMES.map(() => false));
  const [bad, setBad] = useState(NAMES.map(() => false));
  const [ready, setReady] = useState(false);
  const [part, setPart] = useState(0);
  const [failed, setFailed] = useState(false);
  const junction = useRef(createJunction());
  const mark = (set: typeof setLoaded, i: number, value: boolean) => set((all) => all.map((v, n) => (n === i ? value : v)));

  /** Takes the old video off a road. An answer still on its way for it is thrown away. */
  const clear = useCallback((i: number) => {
    const f = feeds.current[i];
    f.turn++;
    f.on = false;
    if (!f.video) return;
    if (f.video.src.startsWith('blob:')) URL.revokeObjectURL(f.video.src);
    f.video.removeAttribute('src');
    f.video.load();
    f.canvas?.getContext('2d')?.clearRect(0, 0, f.canvas.width, f.canvas.height);
  }, []);

  const use = (i: number, src: string) => {
    clear(i);
    const f = feeds.current[i];
    const video = f.video!;
    f.on = true;
    mark(setLoaded, i, true);
    mark(setBad, i, false);
    video.onerror = () => { if (f.on) { f.on = false; mark(setBad, i, true); } };
    video.src = src;
    video.playbackRate = 0.5;
    video.play().catch(() => {});
  };

  const remove = (i: number) => {
    clear(i);
    mark(setLoaded, i, false);
    mark(setBad, i, false);
    junction.current.remove(i);
    setState(junction.current.state(now()) as State);
  };

  // Looks at one picture at a time, road after road, and moves the lights four times a second.
  useEffect(() => {
    let alive = true;
    const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
    const small = document.createElement('canvas');
    const g = small.getContext('2d', { willReadFrequently: true })!;

    const lights = junction.current;
    const finder = startDetector((p) => { if (alive) setPart(p); });
    let size = 0;
    const send = async () => {
      while (alive && !size) {
        try {
          size = await finder.load();
          if (alive) { setReady(true); setFailed(false); }
        } catch {
          if (alive) setFailed(true);
          await pause(5000);
        }
      }
      while (alive) {
        for (let i = 0; i < NAMES.length && alive; i++) {
          const f = feeds.current[i];
          const v = f.video;
          if (!f.on || !v || v.readyState < 2 || v.seeking || document.hidden) continue;
          if (small.width !== size) small.width = small.height = size;
          const turn = f.turn;
          const full = document.createElement('canvas');
          const w = (full.width = v.videoWidth);
          const h = (full.height = v.videoHeight);
          const r = Math.min(size / w, size / h);
          full.getContext('2d')!.drawImage(v, 0, 0);
          g.fillStyle = 'rgb(114,114,114)';
          g.fillRect(0, 0, size, size);
          g.drawImage(full, 0, 0, w * r, h * r);
          try {
            const boxes = await finder.detect(g.getImageData(0, 0, size, size).data);
            if (turn !== f.turn || !alive) continue; // Removed or changed while the model was looking.
            lights.see(i, count(boxes), now());
            setFailed(false);
            draw(f.canvas!, full, boxes, r);
            setState(lights.state(now()) as State);
          } catch {
            if (alive) setFailed(true);
            await pause(2000);
          }
        }
        await pause(100);
      }
    };
    send();
    const timer = setInterval(() => setState(lights.state(now()) as State), 250);
    return () => {
      alive = false;
      clearInterval(timer);
      finder.stop();
      feeds.current.forEach((_, i) => clear(i));
    };
  }, [clear]);

  const addAll = (e: ChangeEvent<HTMLInputElement>) => {
    const free = [0, 1, 2, 3].sort((a, b) => Number(feeds.current[a].on) - Number(feeds.current[b].on));
    [...(e.target.files ?? [])].slice(0, 4).forEach((file, i) => use(free[i], URL.createObjectURL(file)));
    e.target.value = '';
  };

  const road = state?.road ?? null;
  const headline = road === null ? 'Add a video for each road to begin.'
    : state!.phase === 'green' ? `Green now: ${NAMES[road]}, ${state!.left} seconds left.`
    : state!.phase === 'yellow' ? `${NAMES[road]} is on yellow.` : 'All roads are red before the next green.';

  return (
    <main className="dash">
      <header className="dash-top glass">
        <a className="logo" href="/"><i />Green Signal</a>
        <h1>Live dashboard</h1>
      </header>
      <p className="now" role="status">{headline}</p>
      <div className="actions">
        <label className="btn">Add road videos<input type="file" accept="video/*" multiple onChange={addAll} /></label>
        <button type="button" className="btn btn-ghost" onClick={() => NAMES.forEach((_, i) => use(i, SAMPLES[i]))}>Try the sample road videos</button>
        <a className="btn btn-ghost" href="/dashboard/junction">One camera, four roads</a>
        <a className="btn btn-ghost" href="/dashboard/signals">Live signals</a>
      </div>
      <ModelStatus ready={ready} part={part} failed={failed} />
      <div className="roads">
        {NAMES.map((name, i) => {
          const s = state?.roads[i];
          const live = !!s?.live;
          return (
            <article key={name} className="road glass" data-light={live ? s!.light : undefined}>
              <div className="road-head">
                <h2>{name}</h2>
                <span className="lamp">{!live ? (loaded[i] ? 'Starting' : 'No video') : s!.light === 'red' ? 'Red' : `${s!.light === 'green' ? 'Green' : 'Yellow'} ${state!.left} s`}</span>
              </div>
              <div className="screen">
                <video ref={(el) => { feeds.current[i].video = el; }} muted loop playsInline />
                <canvas ref={(el) => { feeds.current[i].canvas = el; }} />
              </div>
              <p className="seen">{bad[i] ? 'This browser cannot play that video. Try an MP4.' : live ? list(s!.counts) || 'No vehicles' : loaded[i] ? 'Waiting for the first look' : 'No video'}</p>
              <p className="figures"><span><b>{live ? s!.area : 0}</b> m² of road used</span><span><b>{live ? s!.green : 0}</b> s of green needed</span></p>
              <div className="actions">
                <label className="btn btn-ghost">Choose video<input type="file" accept="video/*" onChange={(e) => { const file = e.target.files?.[0]; if (file) use(i, URL.createObjectURL(file)); e.target.value = ''; }} /></label>
                <button type="button" className="btn btn-ghost" onClick={() => remove(i)}>Remove</button>
              </div>
            </article>
          );
        })}
      </div>
      <h2>Last green lights</h2>
      <ul className="log">
        {state?.log.length ? state.log.map((e, n) => (
          <li key={n}>{NAMES[e.road]}: {e.green} seconds, {WHY[e.why]}{list(e.counts) ? ` (${list(e.counts)})` : ''}.</li>
        )) : <li>None yet.</li>}
      </ul>
      <p className="small">The vehicles are found in your browser, so your videos never leave your computer. Our model knows cars, motorbikes, rickshaws, qingqis, buses, trucks, bicycles, donkey carts and ambulances, but it still misses many, mostly small or hidden ones. The sample videos are real roads in Lahore, Islamabad and Karachi (Pexels, free licence). This is a demo: it does not control a real traffic light.</p>
    </main>
  );
}
