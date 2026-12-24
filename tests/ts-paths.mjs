// Lets Node run the app's TypeScript files directly in tests.
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
registerHooks({ resolve(spec, ctx, next) {
  if (spec.startsWith('.') && ctx.parentURL && !/\.(ts|m?js|json)$/.test(spec)) { const u = new URL(spec + '.ts', ctx.parentURL); if (existsSync(fileURLToPath(u))) return next(u.href, ctx); }
  return next(spec, ctx);
} });
