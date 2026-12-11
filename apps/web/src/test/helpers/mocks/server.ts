import { createTRPCMsw } from "msw-trpc";
import type { AppRouter } from "@/server/api/root";
import { setupServer } from "msw/node";

export const trpcMsw = createTRPCMsw<AppRouter>();

const mockModelBase = {
  authorId: "user-1",
  data: "",
  createdAt: new Date(0),
  updatedAt: new Date(0),
  published: false,
};

export const server = setupServer(
  trpcMsw.model.get.query((req, res, ctx) => {
    return res(
      ctx.status(200),
      ctx.data({
        ...mockModelBase,
        id: "1",
        name: "Uncle bob",
        author: { id: "user-1", name: "Uncle bob", image: null },
      })
    );
  }),
  trpcMsw.model.create.mutation(async (req, res, ctx) => {
    return res(
      ctx.status(200),
      ctx.data({ ...mockModelBase, id: "2", name: String(await req.json()) })
    );
  })
);
