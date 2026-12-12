import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: ['@syssim/schema', '@syssim/engine', '@syssim/content', '@syssim/ydoc', '@syssim/db', '@syssim/jobs', '@kitionstage/tessera'],
  serverExternalPackages: ['pg-boss', 'postgres', 'nodemailer', '@aws-sdk/client-s3'],
  poweredByHeader: false,
  async headers() {
    const security = [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=()' },
    ];
    return [
      { source: '/((?!embed).*)', headers: [...security, { key: 'X-Frame-Options', value: 'SAMEORIGIN' }] },
      // The embed widget is meant to be framed by blogs.
      { source: '/embed/:path*', headers: [...security, { key: 'Content-Security-Policy', value: 'frame-ancestors *' }] },
    ];
  },
};
export default config;
