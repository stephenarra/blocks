import { createTRPCRouter } from "./trpc";
import { modelRouter } from "./routers/model";
import { mcpTokenRouter } from "./routers/mcpToken";

/**
 * This is the primary router for your server.
 *
 * All routers added in /api/routers should be manually added here
 */
export const appRouter = createTRPCRouter({
  model: modelRouter,
  mcpToken: mcpTokenRouter,
});

// export type definition of API
export type AppRouter = typeof appRouter;
