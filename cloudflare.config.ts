export default {
  worker: {
    name: 'interviewxpert',
    compatibilityDate: '2026-12-26',
    entrypoint: './worker/index.js',
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/*'],
    },
    env: {
      AI: {
        type: 'ai',
      },
      ASSETS: {
        type: 'assets',
      },
    },
  },
};
