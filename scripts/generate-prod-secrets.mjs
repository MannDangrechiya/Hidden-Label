#!/usr/bin/env node
/**
 * Generates cryptographically strong, distinct secrets for production deployment.
 * All values satisfy apps/backend/src/lib/env-guard.ts (>= 32 chars, non-placeholder).
 */
import crypto from "node:crypto";

const hex = (bytes = 32) => crypto.randomBytes(bytes).toString("hex");

console.log("# Generated Production Secrets (paste into .env.production and apps/backend/.env.production)");
console.log(`POSTGRES_PASSWORD=${hex(24)}`);
console.log(`REDIS_PASSWORD=${hex(24)}`);
console.log(`MEDUSA_JWT_SECRET=${hex(32)}`);
console.log(`MEDUSA_COOKIE_SECRET=${hex(32)}`);
console.log(`SHIPROCKET_WEBHOOK_TOKEN=${hex(24)}`);
