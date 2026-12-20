import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { createEmptyEncodedDocument } from "@blocks/core";

import { createTRPCRouter, publicProcedure, protectedProcedure } from "../trpc";

export const modelRouter = createTRPCRouter({
  create: protectedProcedure
    .input(
      z
        .object({
          name: z.string().min(1).max(64).optional(),
          data: z.string().optional(),
          published: z.boolean().optional(),
        })
        .optional()
    )
    .mutation(({ ctx, input }) => {
      return ctx.prisma.model.create({
        data: {
          name: input?.name?.trim() || "Untitled",
          data: input?.data || createEmptyEncodedDocument(),
          published: input?.published ?? false,
          authorId: ctx.session.user.id,
        },
      });
    }),

  fork: protectedProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const source = await ctx.prisma.model.findUnique({
        where: { id: input.id },
      });
      if (!source) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }
      if (!source.published && source.authorId !== ctx.session.user.id) {
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Only published models or your own models may be remixed.",
        });
      }
      const baseName = source.name.replace(/\s*\(Remix\)$/i, "").trim() || "Untitled";
      return ctx.prisma.model.create({
        data: {
          name: `${baseName} (Remix)`.slice(0, 64),
          data: source.data,
          published: false,
          authorId: ctx.session.user.id,
        },
      });
    }),

  get: publicProcedure
    .input(z.object({ id: z.string() }))
    .query(async ({ input, ctx }) => {
      const model = await ctx.prisma.model.findUnique({
        where: { id: input.id },
        include: {
          author: {
            select: { id: true, name: true, image: true },
          },
        },
      });
      if (!model) return null;
      // Private saves are visible only to their owner. Public postcards stay
      // readable without a session for zero-login sharing and remixing.
      if (!model.published && model.authorId !== ctx.session?.user?.id) {
        return null;
      }
      return model;
    }),

  getPublished: publicProcedure
    .input(
      z
        .object({ limit: z.number().optional(), page: z.number().optional() })
        .optional()
    )
    .query(async ({ ctx, input }) => {
      const limit = Math.min(Math.max(input?.limit ?? 8, 1), 24);
      const page = Math.max(input?.page ?? 0, 0);

      // must create a separate count query for now: https://github.com/prisma/prisma/issues/7550
      const res = await ctx.prisma.$transaction([
        ctx.prisma.model.count({ where: { published: true } }),
        ctx.prisma.model.findMany({
          where: { published: true },
          include: {
            author: {
              select: { id: true, name: true, image: true },
            },
          },
          orderBy: { updatedAt: "desc" },
          skip: limit * page,
          take: limit,
        }),
      ]);

      return { count: res[0], data: res[1] };
    }),

  getMine: protectedProcedure.query(({ ctx }) => {
    return ctx.prisma.model.findMany({
      where: { authorId: ctx.session.user.id },
      orderBy: { updatedAt: "desc" },
      take: 50,
    });
  }),

  update: protectedProcedure
    .input(
      z.object({
        id: z.string(),
        data: z.object({ name: z.string(), published: z.boolean() }),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const model = await ctx.prisma.model.findUnique({
        where: { id: input.id },
        select: { id: true, authorId: true },
      });

      if (!model) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }

      if (model.authorId !== ctx.session.user.id) {
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Only owner of model may update.",
        });
      }

      return ctx.prisma.model.update({
        where: { id: input.id },
        data: input.data,
        select: {
          id: true,
          name: true,
          published: true,
          updatedAt: true,
        },
      });
    }),

  delete: protectedProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const model = await ctx.prisma.model.findUnique({
        where: { id: input.id },
        select: { id: true, authorId: true },
      });

      if (!model) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }

      if (model.authorId !== ctx.session.user.id) {
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Only owner of model may delete.",
        });
      }

      return ctx.prisma.model.delete({
        where: { id: input.id },
        select: { id: true },
      });
    }),
});
