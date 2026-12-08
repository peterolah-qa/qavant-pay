import { defineConfig } from 'vitest/config'

// Time zone (W4, journal 6.12): the laptops run in Europe/Bratislava, CI and Netlify in UTC. A test that passes
// only because the machine happens to be in the bank's zone proves nothing, and mutation results differed between
// machines. Pacific/Kiritimati (UTC+14) is neither: its calendar day differs from Bratislava's for 13–14 hours a day,
// so code that leans on the host zone fails everywhere alike. Set HERE, in the main process, so every test process
// starts with it: set later (in a setup file) it did not reach the processes Stryker starts.
process.env.TZ = 'Pacific/Kiritimati'

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'],
    globalSetup: ['tests/global-setup.ts'],
    setupFiles: ['tests/setup-env.ts'],
  },
})
