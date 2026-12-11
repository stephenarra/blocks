import { z } from "zod";
import { TRPCError } from "@trpc/server";

import {
  generateMcpToken,
  MAX_MCP_TOKENS_PER_USER,
} from "@/server/mcpTokens";
import { createTRPCRouter, protectedProcedure } from "../trpc";

const tokenRecordSelect = {
  id: true,
  name: true,
  prefix: true,
  modelId: true,
  model: {
    select: {
      id: true,
      name: true,
    },
  },
  lastUsedAt: true,
  expiresAt: true,
  createdAt: true,
} as const;

export const mcpTokenRouter = createTRPCRouter({
  list: protectedProcedure
    .input(z.object({ modelId: z.string().min(1).optional() }).optional())
    .query(({ ctx, input }) => {
      return ctx.prisma.mcpToken.findMany({
        where: {
          userId: ctx.session.user.id,
          ...(input?.modelId
            ? { OR: [{ modelId: input.modelId }, { modelId: null }] }
            : {}),
        },
        orderBy: { createdAt: "desc" },
        select: tokenRecordSelect,
      });
    }),

  create: protectedProcedure
    .input(
      z.object({
        name: z.string().trim().min(1).max(64),
        modelId: z.string().min(1).optional(),
        expiresInDays: z.number().int().min(1).max(365).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      if (input.modelId) {
        const model = await ctx.prisma.model.findUnique({
          where: { id: input.modelId },
          select: { id: true, authorId: true },
        });
        if (!model) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Model not found" });
        }
        if (model.authorId !== ctx.session.user.id) {
          throw new TRPCError({
            code: "UNAUTHORIZED",
            message: "Only the model owner can create a room-scoped MCP key.",
          });
        }
      }

      const activeCount = await ctx.prisma.mcpToken.count({
        where: {
          userId: ctx.session.user.id,
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
      });
      if (activeCount >= MAX_MCP_TOKENS_PER_USER) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Maximum of ${MAX_MCP_TOKENS_PER_USER} active MCP keys reached. Revoke an unused key first.`,
        });
      }

      const { rawToken, tokenHash, prefix } = generateMcpToken();
      const expiresAt = input.expiresInDays
        ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000)
        : null;

      const record = await ctx.prisma.mcpToken.create({
        data: {
          name: input.name,
          prefix,
          tokenHash,
          userId: ctx.session.user.id,
          modelId: input.modelId ?? null,
          expiresAt,
        },
        select: tokenRecordSelect,
      });

      return { token: rawToken, record };
    }),

  revoke: protectedProcedure
    .input(z.object({ id: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const existing = await ctx.prisma.mcpToken.findUnique({
        where: { id: input.id },
        select: { id: true, userId: true },
      });
      if (!existing) {
        throw new TRPCError({ code: "NOT_FOUND", message: "MCP key not found" });
      }
      if (existing.userId !== ctx.session.user.id) {
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Only the owner of an MCP key may revoke it.",
        });
      }

      await ctx.prisma.mcpToken.delete({
        where: { id: existing.id },
      });

      return { id: existing.id };
    }),
});
