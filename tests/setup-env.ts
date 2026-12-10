// Runs in every test worker before the tests.
// TEST_DATABASE_URL set (CI service / local Docker) → integration tests hit a REAL Postgres,
// so the parallel tests prove real row locking. Not set → fast in-memory store.
// Never uses DATABASE_URL directly, so a production connection string can't be hit by accident.
if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL
  process.env.SANDBOX_STORE = 'postgres'
} else {
  delete process.env.DATABASE_URL
  process.env.SANDBOX_STORE = 'memory'
}

// #77: production allows 1 new sandbox per client per hour. Tests create hundreds, mostly without a client
// address, so the limit is lifted here; tests/integration/rate-limit.test.ts sets it per test (vi.stubEnv).
process.env.QP_SANDBOX_LIMIT_PER_HOUR ??= '1000000'
