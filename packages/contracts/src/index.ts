/**
 * Shared contract between apps/server and apps/web.
 *
 * Every REST response and socket message is defined here as a zod schema,
 * and both sides import the schema and its inferred type. The first feature
 * (market data stream) adds the real schemas through the OpenSpec flow.
 */
export const PROTOCOL_VERSION = 1;
