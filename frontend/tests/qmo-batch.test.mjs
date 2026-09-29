import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateAllPorts } from '../src/app/qmo/calculateAllPorts.ts';

const part = {scenario_id: 1, port: 'A', lanes_rows: 2, daily_metrics_rows: 1, shift_summary_rows: 3, dates_processed: 1};
test('all ports/dates are calculated sequentially with bounded requests', async () => {
  const calls = []; const progress = []; let active = 0;
  const result = await calculateAllPorts(1, ['A', 'B', 'A', 'Empty'], {
    dates: async (_, port) => port === 'Empty' ? [] : ['2026-10-02','2026-10-01','2026-10-01'],
    calculate: async (id, params) => {
      assert.equal(++active, 1); assert.equal(id, 1);
      assert.ok(params.port_name); assert.ok(params.date);
      calls.push(params); await new Promise(r => setTimeout(r, 1)); active--;
      return part;
    },
    progress: (done,total) => progress.push([done,total]),
  });
  assert.equal(calls.length,4); assert.equal(result.lanes_rows,8);
  assert.equal(result.dates_processed,2); assert.deepEqual(progress.at(-1),[4,4]);
});
test('failure stops further requests without reporting all-port success', async () => {
  let calls=0; const progress=[];
  await assert.rejects(calculateAllPorts(1,['A','B','C'], {
    dates: async () => ['2026-10-01'],
    calculate: async () => { if (++calls===2) throw new Error('504'); return part; },
    progress: done => progress.push(done),
  }), /504/);
  assert.equal(calls,2); assert.equal(Math.max(...progress),1);
});
test('empty data never sends an unscoped calculation request', async () => {
  await assert.rejects(calculateAllPorts(1,['A'], {
    dates: async () => [], calculate: async () => {throw new Error('unexpected request');}, progress:()=>{},
  }), /No forecast dates/);
});
