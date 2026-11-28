import http from "http";
import * as Y from "yjs";
import type WSSharedDoc from "./WSSharedDoc";

const CALLBACK_URL = process.env.CALLBACK_URL
  ? new URL(process.env.CALLBACK_URL)
  : null;
const CALLBACK_TIMEOUT = parseInt(process.env.CALLBACK_TIMEOUT || "5000", 10);
const CALLBACK_OBJECTS: Record<string, string> = process.env.CALLBACK_OBJECTS
  ? (JSON.parse(process.env.CALLBACK_OBJECTS) as Record<string, string>)
  : {};

export const isCallbackSet = Boolean(CALLBACK_URL);

export const callbackHandler = (
  _update: Uint8Array,
  _origin: unknown,
  doc: Y.Doc
) => {
  if (!CALLBACK_URL) return;
  const wsDoc = doc as WSSharedDoc;
  const room = wsDoc.name;
  const data: Record<string, { type: string; content: unknown }> = {};

  for (const [sharedObjectName, sharedObjectType] of Object.entries(
    CALLBACK_OBJECTS
  )) {
    const content = getContent(sharedObjectName, sharedObjectType, wsDoc);
    if (content) {
      data[sharedObjectName] = {
        type: sharedObjectType,
        content: content.toJSON(),
      };
    }
  }

  callbackRequest(CALLBACK_URL, CALLBACK_TIMEOUT, { room, data });
};

const callbackRequest = (url: URL, timeout: number, data: object) => {
  const payload = JSON.stringify(data);
  const options = {
    hostname: url.hostname,
    port: url.port,
    path: url.pathname,
    timeout,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(payload),
    },
  };

  const req = http.request(options);
  req.on("timeout", () => {
    console.warn("Callback request timed out.");
    req.destroy();
  });
  req.on("error", (e) => {
    console.error("Callback request error.", e);
    req.destroy();
  });
  req.write(payload);
  req.end();
};

const getContent = (
  objName: string,
  objType: string,
  doc: WSSharedDoc
): { toJSON: () => unknown } | null => {
  switch (objType) {
    case "Array":
      return doc.getArray(objName);
    case "Map":
      return doc.getMap(objName);
    case "Text":
      return doc.getText(objName);
    case "XmlFragment":
      return doc.getXmlFragment(objName);
    default:
      return null;
  }
};
