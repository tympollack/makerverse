// lib/sdk/index.ts
/**
 * Makerverse Headless SDK (makerverse_sdk)
 *
 * Framework-agnostic runtime modules shared across web, React Native, Cozy, and Critterverse:
 *  - 600s cart-reservation countdown timer & heartbeat controller
 *  - Offline demand queue (SQLite / Hive / memory adapters) & flush worker
 *  - Spatial tag coordinate helpers & universal deep-link generators/parsers
 */

export * from "./holdTimer";
export * from "./offlineQueue";
export * from "./spatialDeepLinks";
