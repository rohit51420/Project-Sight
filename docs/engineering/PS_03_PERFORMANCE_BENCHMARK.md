# PS-03 Performance Benchmark Report

## Environment & Dataset

- **Date**: `2026-12-20`
- **Runtime**: Node.js `v26.13.0` on Windows (local laptop, 16 GB RAM class)
- **Database**: Disposable Docker MySQL `8.0.46` (`127.0.0.1:3307`, 1 CPU, 1 GB RAM)
- **Script**: [`scripts/benchmark.mjs`](../../scripts/benchmark.mjs)
- **Synthetic Dataset**: 40 background users, 40 background projects, 25 active tenders (100 BOQ items), 5 documents of 250 KB each (~1.25 MB total base64 content).

> [!NOTE]
> These benchmarks measure local synthetic single-node latency for regression and before/after engineering comparison. They do **not** represent production-scale throughput or multi-instance load guarantees.

## Before (PS-02 `f515949`) vs After (PS-03)

| Benchmark | Iterations | Before Avg (ms) | After Avg (ms) | Before p95 (ms) | After p95 (ms) | Change |
|---|---:|---:|---:|---:|---:|---|
| `GET /auth/me` (42 users) | 20 | 6.64 | 4.46 | 10.45 | 4.82 | **-32.8% avg / -53.9% p95** |
| `GET /tenders` (25 tenders, 5×250 KB docs) | 10 | 181.57 | 22.78 | 202.94 | 39.61 | **8.0× faster** |
| `GET /tenders?page=1&limit=10` (paginated) | 10 | N/A | 12.76 | N/A | 13.99 | **14.2× faster vs PS-02 `/tenders`** |
| `GET /workspace` (25 tenders, 5×250 KB docs) | 10 | 177.69 | 21.05 | 188.08 | 32.66 | **8.4× faster** |
| `GET /analytics` (25 tenders, 100 BOQ) | 10 | N/A | 20.95 | N/A | 24.67 | New real analytics endpoint |
| `GET /search?q=Bench` | 10 | N/A | 13.40 | N/A | 14.85 | New scoped search endpoint |
| `GET /tenders/:id` (with 250 KB doc) | 15 | 21.31 | 14.78 | 33.70 | 17.24 | **-30.6% avg / -48.8% p95** |
| `GET /projects/:id` (41 projects in DB) | 15 | 13.99 | 9.62 | 19.61 | 10.17 | **-31.2% avg / -48.1% p95** |
| 20 concurrent writes across 2 tenants | 1 batch | 206.22 | 147.47 | — | — | **-28.5% wall time** |
| Server RSS Memory | — | 117.27 MB | 114.59 MB | — | — | `-2.68 MB` |

## Root-Cause Optimizations Applied

1. **Eliminated `LONGTEXT` document content reads** from metadata list/detail/overview/analytics queries (`{ exclude: ['content'] }`). Binary `content` is loaded only on `/file` download and `/analyze`.
2. **Eliminated N+1 per-tender fan-out** in `/workspace`, `/tenders`, `/projects`, and `/analytics` using batched `IN (...)` queries (`listByParentIds`).
3. **Eliminated full-table scans** on `users`, `sessions`, `password_resets`, and `owned()` checks via indexed `get`, `findOne`, and single-query parent-chain `JOIN`s.
4. **Replaced global `workspace_lock` serialization** with tenant/aggregate-scoped row locks (`lockUserId`, `lockTenderId`). `workspace_lock` is retained only for demo workspace capacity enforcement (`< 50`).
5. **Added targeted MySQL composite indexes** via versioned migration `002_ps03_indexes_and_constraints.js` (`EXPLAIN` verified).
