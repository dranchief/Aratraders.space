'use strict';

/**
 * cPanel Phusion Passenger Node.js startup entry point for https://aratraders.space
 *
 * In cPanel -> Setup Node.js App:
 *   - Node.js version: 20.x or 22.x
 *   - Application mode: Production
 *   - Application URL: aratraders.space
 *   - Application startup file: app.cjs
 */

process.env.NODE_ENV = process.env.NODE_ENV || 'production';
process.env.APP_URL = process.env.APP_URL || 'https://aratraders.space';
process.env.SAFEWALLET_PUBLIC_API_URL =
  process.env.SAFEWALLET_PUBLIC_API_URL || 'https://aratraders.space';

(async () => {
  const { tsImport } = await import('tsx/esm/api');
  await tsImport('./server.ts', __filename);
})().catch((err) => {
  console.error('[aratraders.space] Failed to start server via app.cjs:', err);
  process.exit(1);
});
