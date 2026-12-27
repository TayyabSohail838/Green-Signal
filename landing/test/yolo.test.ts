import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('the browser runs the same model and signal rules as ../green-signal', () => {
  const read = (f: string) => fs.readFileSync(new URL(`../${f}`, import.meta.url));
  const text = (f: string) => read(f).toString('utf8').replaceAll('\r\n', '\n');
  const { file } = JSON.parse(text('public/yolo/model.json'));
  for (const [ours, theirs] of [['public/yolo/yolo.js', 'yolo.js'], ['public/yolo/model.json', 'model/model.json'], ['lib/signal/junction.mjs', 'junction.mjs'], ['lib/signal/sim.js', 'sim.js']]) {
    assert.equal(text(ours), text(`../green-signal/${theirs}`), `copy ${theirs} again`);
  }
  assert.ok(read(`public/yolo/${file}`).equals(read(`../green-signal/model/${file}`)), 'copy the model again');
});
