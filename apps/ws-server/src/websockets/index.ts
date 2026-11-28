import type { IncomingMessage, Server } from "http";
import ws from "ws";
import { setupWSConnection } from "./utils";

export interface WSServerOptions {
  /**
   * Optional hook to authorize incoming WebSocket upgrades before attaching to a document.
   * Return false to reject with 401 Unauthorized.
   */
  authorizeUpgrade?: (req: IncomingMessage) => Promise<boolean> | boolean;
}

const wsServer = async (
  expressServer: Server,
  options: WSServerOptions = {}
) => {
  const wss = new ws.Server({ noServer: true });

  expressServer.on("upgrade", async (request, socket, head) => {
    if (options.authorizeUpgrade) {
      const allowed = await options.authorizeUpgrade(request);
      if (!allowed) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }
    }

    wss.handleUpgrade(request, socket, head, (websocket) => {
      wss.emit("connection", websocket, request);
    });
  });

  wss.on("connection", (conn, req) => {
    void setupWSConnection(conn, req);
  });

  return wss;
};

export default wsServer;
