// cPanel Phusion Passenger startup wrapper for Aratraders Short-Video Platform
'use strict';

process.env.NODE_ENV = process.env.NODE_ENV || 'production';

(async () => {
  try {
    const { register } = await import('tsx/esm/api');
    register();
    await import('./server.ts');
  } catch (err) {
    console.error('[cPanel app.cjs] Failed to boot server.ts:', err);
    process.exit(1);
  }
})();
