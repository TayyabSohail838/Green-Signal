# Green Signal landing page

A 3D city behind the page, drawn as a flat illustration, with traffic and signals simulated in your browser.

```
npm install
npm run dev     # http://localhost:4300
npm test        # simulation tests
```

"Check live" opens `/dashboard`. It finds the vehicles in your browser, so it needs no backend. The first visit downloads about 50 MB.

To put it online on Vercel, set Root Directory to `landing` and Framework Preset to Next.js.

| Folder | Holds |
| --- | --- |
| `app/dashboard/` | The live dashboard for the four road videos |
| `app/dashboard/junction/` | One camera over a four-way junction, with a signal for each road |
| `app/dashboard/signals/` | Two roads, one busy and one quiet: the model counts who is waiting, and each clip moves on when its signal turns green |
| `public/yolo/`, `lib/signal/` | The vehicle finder and the signal rules, copied from `../green-signal`. Copy them again after a change there; `npm test` checks this. |
| `sim/` | Traffic, signals and the ambulance, in plain TypeScript |
| `components/scene/` | The 3D city, camera and picking |
| `components/ui/`, `components/sections/` | Controls, info cards and page text |

The junction video is [Junction with busy traffic](https://mixkit.co/free-stock-video/junction-with-busy-traffic-27705/) from Mixkit (Mixkit free licence). The road corners are measured by hand for this clip, so another camera needs its own.

The figures on the page come from this simulation, not from real roads.
`design.md` describes an earlier neon look; the art style was changed to a flat illustration.

On the live signals page, Road A is the [Lahore queue](https://www.pexels.com/video/lahore-roads-traffic-17814090/) (Pexels licence) and Road B is cut from [Mixkit clip 57](https://mixkit.co/free-stock-video/57/) (Mixkit free licence), slowed down. The waiting areas and the times of each part are measured by hand. This page divides 38 seconds of green between the two roads by how much road the waiting vehicles fill (`share` in `junction.mjs`), so each gets 8 to 30 seconds.
