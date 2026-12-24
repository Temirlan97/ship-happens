import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    // Each game brings its own tests and set-up. Coverage is only held to a
    // bar for v2: v1 is the finished old game, kept as it was.
    projects: ['v1', 'v2'].map((v) => ({
      extends: true,
      test: { name: v, include: [`${v}/tests/**/*.test.js`], setupFiles: [`./${v}/tests/helpers/setupEnv.js`] }
    })).concat({ extends: true, test: { name: 'both', include: ['tests/*.test.js'], environment: 'node' } }),
    coverage: {
      provider: 'v8',
      include: ['v2/js/**/*.js', 'functions/v2/_shared/**/*.js'],
      exclude: ['v2/js/main.js'],
      reporter: ['text', 'html'],
      thresholds: {
        // Logic-bearing files are held to ~100%; the 3D scene (view.js,
        // models.js) is smoke-tested against a fake renderer, and gl.js's
        // WebGL half can't run in jsdom at all, so it has no threshold —
        // see tests/README.md. functions/_shared is
        // the anti-cheat plausibility check and the name-content filter —
        // exactly the "silent regression would matter" category, same bar
        // as js/config.js. The thin functions/api/** request handlers are
        // deliberately left out of `include` — see tests/README.md's
        // leaderboard section for why (not disproportionate integration-test
        // infra for a handful of single-table endpoints).
        'v2/js/config.js': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'v2/js/camera.js': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'v2/js/path.js': { statements: 90, branches: 85, functions: 90, lines: 90 },
        'v2/js/entities.js': { statements: 80, branches: 75, functions: 85, lines: 80 },
        'v2/js/models.js': { statements: 90, functions: 90, lines: 90 },
        'v2/js/view.js': { statements: 80, functions: 80, lines: 80 },
        'v2/js/waves.js': { statements: 100, branches: 95, functions: 100, lines: 100 },
        'v2/js/game.js': { statements: 90, branches: 85, functions: 90, lines: 90 },
        'functions/v2/_shared/plausibility.js': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'functions/v2/_shared/nameFilter.js': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'v2/js/replay.js': { statements: 95, branches: 90, functions: 95, lines: 95 },
        'functions/v2/_shared/runLog.js': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'functions/v2/_shared/http.js': { statements: 95, branches: 90, functions: 95, lines: 95 },
        'functions/v2/_shared/adminAuth.js': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'functions/v2/_shared/rateLimit.js': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'functions/v2/_shared/feedbackFilter.js': { statements: 100, branches: 100, functions: 100, lines: 100 }
      }
    }
  }
});
