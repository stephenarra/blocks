import * as Y from "yjs";
import { toUint8Array } from "js-base64";
import { encodeYDoc } from "@blocks/core";
import { prisma } from "database";
import { RedisPersistence } from "y-redis";

import type WSSharedDoc from "./WSSharedDoc";

const redisOpts = process.env.REDIS_URL as unknown as Record<string, unknown>;
const provider = new RedisPersistence({ redisOpts });

/*
 * Prisma = long term state
 * Redis = session state as long as someone has the document open
 *
 * Prisma is updated as soon as everyone leaves the session
 */
export interface PersistenceAdapter {
  bindState: (docName: string, ydoc: WSSharedDoc) => Promise<unknown>;
  writeState: (docName: string, ydoc: WSSharedDoc) => Promise<void>;
}

const persistence: PersistenceAdapter & { provider: RedisPersistence } = {
  provider,
  bindState: async (docName: string, ydoc: WSSharedDoc) => {
    const doc = provider.docs.get(docName);
    if (doc) {
      return doc;
    }

    // Initialize doc from Postgres
    const model = await prisma.model.findUnique({ where: { id: docName } });
    if (model?.data) {
      Y.applyUpdate(ydoc, toUint8Array(model.data));
    }

    provider.closeDoc(docName);
    return provider.bindState(docName, ydoc);
  },
  writeState: async (docName: string, ydoc: WSSharedDoc) => {
    const base64Encoded = encodeYDoc(ydoc);

    provider.clearDocument(docName);

    const model = await prisma.model.findUnique({ where: { id: docName } });

    if (!model) {
      console.log("UPDATE::not_found::", docName);
      return;
    }

    if (model.data === base64Encoded) {
      console.log("UPDATE::none::", docName);
      return;
    }

    await prisma.model.update({
      where: { id: docName },
      data: { data: base64Encoded },
    });

    console.log("UPDATE::updated::", docName);
  },
};

export { persistence };
