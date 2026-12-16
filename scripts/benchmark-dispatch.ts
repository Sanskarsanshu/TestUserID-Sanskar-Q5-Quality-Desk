import http from 'http';
import { AddressInfo } from 'net';
import { createApp } from '../src/server/app';
import { loadConfig } from '../src/server/config';
import { openDatabase } from '../src/server/db/connection';
import { initializeSchema } from '../src/server/db/schema';
import { seedDatabase } from '../src/server/db/seed';
import { splitLot } from '../src/server/modules/inventory/inventory.service';
import { releaseLot } from '../src/server/modules/containment/containment.service';

async function runBenchmark() {
  const dbPath = './data/benchmark-dispatch.db';
  const fs = await import('fs');
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(dbPath + suffix)) fs.unlinkSync(dbPath + suffix);
  }

  const db = openDatabase(dbPath);
  initializeSchema(db);
  seedDatabase(db);

  // Create a real released good child lot so we benchmark full ALLOW path (deepest DB verification)
  const inspector = { id: 'USR-DEEPA', username: 'deepa', display_name: 'Deepa', role: 'inspector' as const };
  const qHead = { id: 'USR-VIKRAM', username: 'vikram', display_name: 'Vikram', role: 'quality_head' as const };

  const split = splitLot(db, {
    parentLotId: 'LOT-901',
    goodQuantity: 40,
    reworkQuantity: 0,
    scrapQuantity: 0,
    actor: inspector,
  });
  const releasedLotId = split.children[0].lot_id;
  releaseLot(db, { lotId: releasedLotId, packedVerified: true, actor: qHead });

  const apiKey = 'benchmark-dispatch-key';
  const config = loadConfig({ databasePath: dbPath, dispatchApiKey: apiKey, port: 0 });
  const app = createApp(db, config);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;

  const url = `http://127.0.0.1:${port}/dispatch/check/${releasedLotId}`;

  // Warmup 20 requests
  for (let i = 0; i < 20; i++) {
    const res = await fetch(url, { headers: { 'X-API-Key': apiKey } });
    const body = (await res.json()) as { decision: string };
    if (body.decision !== 'ALLOW') throw new Error(`Expected ALLOW, got ${body.decision}`);
  }

  // Measure 200 sequential requests over real localhost HTTP + SQLite WAL file
  const N = 200;
  const latencies: number[] = [];
  for (let i = 0; i < N; i++) {
    const t0 = process.hrtime.bigint();
    const res = await fetch(url, { headers: { 'X-API-Key': apiKey } });
    const body = (await res.json()) as { decision: string };
    const elapsedMs = Number(process.hrtime.bigint() - t0) / 1_000_000;
    if (res.status !== 200 || body.decision !== 'ALLOW') {
      throw new Error(`Unexpected response at iteration ${i}: ${res.status} ${JSON.stringify(body)}`);
    }
    latencies.push(elapsedMs);
  }

  latencies.sort((a, b) => a - b);
  const avg = latencies.reduce((a, b) => a + b, 0) / latencies.length;
  const p50 = latencies[Math.floor(N * 0.5)];
  const p95 = latencies[Math.floor(N * 0.95)];
  const p99 = latencies[Math.floor(N * 0.99)];
  const max = latencies[N - 1];
  const min = latencies[0];

  console.log('=== Dispatch Authorization Latency Benchmark ===');
  console.log(`Endpoint:   GET /dispatch/check/${releasedLotId} (full ALLOW ancestry + conservation + release verification)`);
  console.log(`Database:   SQLite WAL file (${dbPath})`);
  console.log(`Samples:    ${N} requests (after 20 warmup requests)`);
  console.log(`Min:        ${min.toFixed(2)} ms`);
  console.log(`Avg:        ${avg.toFixed(2)} ms`);
  console.log(`P50:        ${p50.toFixed(2)} ms`);
  console.log(`P95:        ${p95.toFixed(2)} ms`);
  console.log(`P99:        ${p99.toFixed(2)} ms`);
  console.log(`Max:        ${max.toFixed(2)} ms`);
  console.log(`Target <50ms met (P99 < 50ms): ${p99 < 50 ? 'YES' : 'NO'}`);

  await new Promise<void>((resolve) => server.close(() => resolve()));
  db.close();
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(dbPath + suffix)) fs.unlinkSync(dbPath + suffix);
  }
}

runBenchmark().catch((err) => {
  console.error(err);
  process.exit(1);
});
