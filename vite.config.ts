import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { uiFonts } from './scripts/ui-fonts.mjs';

export default defineConfig({
  plugins: [
    uiFonts(),
    react(),
    {
      name: 'require-production-auth-config',
      apply: 'build',
      configResolved({ mode, env }) {
        if (mode === 'browser-test') return;
        const missing = [
          'VITE_SUPABASE_URL',
          'VITE_SUPABASE_ANON_KEY',
          'VITE_PUBLIC_SITE_URL',
        ].filter((name) => !env[name]?.trim());
        if (missing.length)
          throw new Error(`The admin app requires these build variables: ${missing.join(', ')}`);
        const publicSite = new URL(env.VITE_PUBLIC_SITE_URL);
        if (!['https:', 'http:'].includes(publicSite.protocol))
          throw new Error('VITE_PUBLIC_SITE_URL requires an HTTP(S) origin');
      },
    },
  ],
  server: {
    port: 3000,
    host: true,
  },
});
