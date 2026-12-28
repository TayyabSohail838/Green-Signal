'use client';
import { useEffect, useRef, useState } from 'react';
import { startDetector, type Box } from '../../../lib/detector.ts';
import { createJunction } from '../../../lib/signal/junction.mjs';
import { count, list, ModelStatus, now, WHY, type Counts, type State } from '../Dashboard.tsx';

// wait: loops while the signal is red. go: plays on green. gather: plays once, then the next part follows. rate: playing speed.
type Part = { kind: 'wait' | 'go' | 'gather'; from: number; to: number; rate?: number };
type Road = { name: string; src: string; zone: [number, number][]; line?: number; parts: Part[] };
// Measured by hand, in seconds of each clip. zone: where vehicles wait; its side number `line` is the stop line, if the clip shows one.
const ROADS: Road[] = [
  { name: 'Road A', src: '/lahore-queue.mp4', zone: [[0, 0.3], [1, 0.3], [1, 1], [0, 1]], parts: [{ kind: 'wait', from: 0, to: 4.5 }, { kind: 'go', from: 5.5, to: 13.9 }] },
  { name: 'Road B', src: '/quiet-road.mp4', zone: [[0.47, 0], [0.57, 0.27], [0.24, 0.6], [0.17, 0.45], [0, 0.2], [0, 0]], line: 1, parts: [
    { kind: 'gather', from: 0, to: 6.5, rate: 0.6 }, // empty
    { kind: 'gather', from: 11.7, to: 13.3, rate: 0.7 }, // one or two cars arrive
    { kind: 'wait', from: 13.3, to: 13.95, rate: 0.4 },
    { kind: 'go', from: 6.7, to: 10.4 },
  ] },
];
const COLOUR = { red: '#ff4a3d', yellow: '#ffc23d', green: '#2fd07c' };
const FADE = 350;
const SHARE = 38; // Seconds of green that the two roads share by their traffic: 8 to 30 each.
const total = (c: Counts) => Object.values(c).reduce((a, b) => a + b, 0);
const waiting = (c: Counts) => { const n = total(c); return `${n} ${n === 1 ? 'vehicle' : 'vehicles'} waiting`; };

const inside = (x: number, y: number, zone: [number, number][]) => zone.reduce((odd, [ax, ay], i) => {
  const [bx, by] = zone[(i + 1) % zone.length];
  return (ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !odd : odd;
}, false);

/** Plays one road: its vehicles wait on red, and move when our signal is green. */
class Player {
  part = 0;
  boxes: Box[] = [];
  private old = document.createElement('canvas');
  private cut = -FADE;
  constructor(readonly road: Road, readonly video: HTMLVideoElement, readonly canvas: HTMLCanvasElement) {
    this.old.width = canvas.width = 960;
    this.old.height = canvas.height = 540;
  }
  get kind() { return this.road.parts[this.part].kind; }
  private jump(part: number) {
    this.old.getContext('2d')!.drawImage(this.video, 0, 0, 960, 540);
    this.cut = performance.now();
    this.part = part;
    this.video.playbackRate = this.road.parts[part].rate ?? 1;
    this.video.currentTime = this.road.parts[part].from;
    if (this.kind !== 'wait') this.boxes = [];
  }
  /** Moves to the next part of the clip that fits the signal. */
  light(light: State['roads'][0]['light'], seconds: number) {
    if (light === 'green' && this.kind !== 'go') {
      const next = this.road.parts.findIndex((p, i) => i >= this.part && p.kind === 'go');
      this.jump(next < 0 ? 1 : next);
      const p = this.road.parts[this.part];
      this.video.playbackRate = Math.min(1.3, Math.max(0.5, (p.to - p.from) / Math.max(1, seconds)));
    }
    if (light !== 'green' && this.kind === 'go') this.jump((this.part + 1) % this.road.parts.length);
  }
  draw(light: State['roads'][0]['light'], on: boolean) {
    const p = this.road.parts[this.part];
    if (!this.video.seeking && this.video.currentTime >= p.to) {
      this.jump(on && p.kind === 'gather' ? (this.part + 1) % this.road.parts.length : this.part);
    } else if (this.video.paused) this.video.play().catch(() => {});
    const g = this.canvas.getContext('2d')!;
    const age = (performance.now() - this.cut) / FADE;
    if (!this.video.seeking) g.drawImage(this.video, 0, 0, 960, 540);
    if (age < 1 || this.video.seeking) { g.globalAlpha = this.video.seeking ? 1 : 1 - age; g.drawImage(this.old, 0, 0); g.globalAlpha = 1; }
    const z = this.road.zone.map(([x, y]) => [x * 960, y * 540]);
    g.beginPath(); z.forEach(([x, y]) => g.lineTo(x, y)); g.closePath();
    g.fillStyle = `${COLOUR[light]}1f`; g.fill();
    if (this.road.line !== undefined) {
      const a = z[this.road.line], b = z[(this.road.line + 1) % z.length];
      g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]);
      g.strokeStyle = COLOUR[light]; g.lineWidth = 9; g.stroke();
    }
    g.lineWidth = 3; g.font = '700 17px sans-serif';
    for (const o of this.boxes) {
      g.strokeStyle = g.fillStyle = '#3ef29a';
      g.strokeRect(o.x, o.y, o.w, o.h);
      const w = g.measureText(o.type).width + 10;
      g.fillRect(o.x - 1.5, o.y - 21, w, 21);
      g.fillStyle = '#1c1419'; g.fillText(o.type, o.x + 4, o.y - 5);
    }
  }
}

export function Signals() {
  const videos = useRef<(HTMLVideoElement | null)[]>([]);
  const canvases = useRef<(HTMLCanvasElement | null)[]>([]);
  const started = useRef(false);
  const [on, setOn] = useState(false);
  const [state, setState] = useState<State | null>(null);
  const [seen, setSeen] = useState(0);
  const [ready, setReady] = useState(false);
  const [part, setPart] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
    const players = ROADS.map((r, i) => new Player(r, videos.current[i]!, canvases.current[i]!));
    const lights = createJunction({ share: SHARE });
    const finder = startDetector((p) => { if (alive) setPart(p); });
    const looks = ROADS.map(() => 0);
    let current: State | null = null;
    // No road opens before the model has looked at both twice.
    const tick = () => {
      if (looks.some((n) => n < 2)) return;
      current = lights.state(now()) as State;
      players.forEach((p, i) => p.light(current!.roads[i].light, current!.left));
      setState(current);
    };
    const timer = setInterval(tick, 100);
    let frame = 0;
    const paint = () => { players.forEach((p, i) => p.draw(current?.roads[i].light ?? 'red', !!current)); frame = requestAnimationFrame(paint); };
    paint();
    const run = async () => {
      let size = 0;
      while (alive && !size) {
        try { size = await finder.load(); if (alive) { setReady(true); setFailed(false); } } catch { if (alive) setFailed(true); await pause(5000); }
      }
      const small = document.createElement('canvas');
      small.width = small.height = size;
      const g = small.getContext('2d', { willReadFrequently: true })!;
      const r = size / 960;
      for (let i = 0; alive; i = (i + 1) % ROADS.length) {
        const p = players[i];
        if (!started.current || p.video.readyState < 2 || p.video.seeking || document.hidden) { await pause(60); continue; }
        g.fillStyle = 'rgb(114,114,114)';
        g.fillRect(0, 0, size, size);
        g.drawImage(p.video, 0, 0, size, 540 * r);
        const from = p.part;
        try {
          const all = (await finder.detect(g.getImageData(0, 0, size, size).data)).map((b) => ({ ...b, x: b.x / r, y: b.y / r, w: b.w / r, h: b.h / r }));
          if (!alive) return;
          const queue = all.filter((b) => inside((b.x + b.w / 2) / 960, (b.y + b.h / 2) / 540, p.road.zone));
          lights.see(i, count(queue), now());
          if (p.part === from && p.kind === 'wait') p.boxes = queue; // Moving vehicles have left their box by the time the model answers.
          looks[i]++;
          setSeen((n) => n + 1);
          setFailed(false);
        } catch { if (alive) setFailed(true); await pause(2000); }
        await pause(30);
      }
    };
    run();
    return () => { alive = false; clearInterval(timer); cancelAnimationFrame(frame); finder.stop(); };
  }, []);

  const road = state?.road ?? null;
  const top = state?.log[0];
  const headline = !on ? 'Both signals are red.'
    : road === null ? (seen ? 'Counting the vehicles on each road.' : 'Looking for vehicles.')
    : state!.phase === 'green' && !state!.roads[1 - road].area && !list(state!.roads[1 - road].counts) ? `${ROADS[1 - road].name} is empty, so ${ROADS[road].name} stays green.`
    : state!.phase === 'green' ? `${ROADS[road].name} opens for ${top!.green} seconds: ${waiting(top!.counts)}.`
    : state!.phase === 'yellow' ? `${ROADS[road].name} is closing.` : 'Both red. Choosing the next road.';

  return (
    <main className="dash">
      <header className="dash-top glass">
        <a className="logo" href="/"><i />Green Signal</a>
        <h1>Live signals</h1>
        <a className="link" href="/dashboard">Back to the dashboard</a>
      </header>
      <div className="sig-head">
        <p className="now" role="status">{headline}</p>
        {!on && <button type="button" className="btn" disabled={!ready} onClick={() => { started.current = true; setOn(true); }}>Start the AI</button>}
      </div>
      <ModelStatus ready={ready} part={part} failed={failed} />
      <div className="sig">
        {ROADS.map((r, i) => {
          const s = state?.roads[i];
          const light = s?.light ?? 'red';
          const green = state && road === i ? state.log[0].green : s?.green ?? 0; // The open road keeps the time it was given.
          return (
            <article key={r.name} className="road glass" data-light={light}>
              <div className="screen">
                <video ref={(el) => { videos.current[i] = el; }} src={r.src} muted playsInline preload="auto" />
                <canvas ref={(el) => { canvases.current[i] = el; }} role="img" aria-label={`${r.name}, with a box around each waiting vehicle`} />
                <div className="post" role="img" aria-label={`${r.name} is ${light}`}>
                  {(['red', 'yellow', 'green'] as const).map((c) => <i key={c} className={c === light ? 'on' : ''}>{c === light && c !== 'red' ? state!.left : ''}</i>)}
                </div>
              </div>
              <div className="need">
                <span>{r.name}</span>
                <span>{s ? list(s.counts) || 'No vehicles' : 'Not checked yet'}</span>
                <span className="bar"><b style={{ width: `${(green / (SHARE - 8)) * 100}%` }} /></span>
                <strong>{green} s green</strong>
              </div>
            </article>
          );
        })}
      </div>
      <h2 className="picks">What the AI decided</h2>
      <ul className="log">
        {state?.log.length ? state.log.slice(0, 2).map((e, n) => (
          <li key={state.log.length - n}>{ROADS[e.road].name}, {e.green} seconds: {list(e.counts) || 'no vehicles'}. {e.why === 'share' ? (e.green > SHARE / 2 ? 'More traffic, more time.' : 'Less traffic, less time.') : `Why: ${WHY[e.why]}.`}</li>
        )) : <li>Nothing yet.</li>}
      </ul>
      <p className="small">Recorded road clips (Road A: Lahore, Pexels. Road B: Mixkit. Free licences). The AI counts the waiting vehicles and shares the green time by how much road they fill, 8 to 30 seconds each. Each clip then moves on when its signal here turns green.</p>
    </main>
  );
}
