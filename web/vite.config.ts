import { readFileSync } from 'node:fs';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const packageVersion = (
  JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }
).version;

export default defineConfig({
  plugins: [react()],
  define: {
    __SERVORA_APP_VERSION__: JSON.stringify(packageVersion),
  },
  // Preload the editor with JobDetail. Keep its CSS and submit gate alongside
  // it to avoid a circular import back into the route chunk.
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{
            name: 'job-meeting',
            test: /[/\\]src[/\\]jobs[/\\](Meeting(Details|Declaration)\.tsx|meeting-submit-gate\.ts|meeting-details\.css)$/,
            includeDependenciesRecursively: false,
          }],
        },
      },
    },
  },
  server: {
    port: 5173,
    allowedHosts: ['.trycloudflare.com'],
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}'],
    setupFiles: ['./vitest.setup.ts'],
  },
});
