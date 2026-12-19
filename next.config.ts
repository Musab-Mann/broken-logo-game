import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Keep the app on Vercel's Node.js runtime; game APIs will live under app/api.
  poweredByHeader: false,
  outputFileTracingIncludes: {
    '/api/image/[n]': ['./assets/logos/**/*'],
    '/api/game': ['./assets/logos/**/*'],
    '/api/logos': ['./assets/logos/**/*'],
  },
};

export default nextConfig;
