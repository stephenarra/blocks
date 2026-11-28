import { ModelRoom, type Env } from "./model-room";

export { ModelRoom };

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

const worker: ExportedHandler<Env> = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (url.pathname === "/health" || url.pathname === "/health/") {
      return new Response(JSON.stringify({ status: "ok" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          ...corsHeaders,
        },
      });
    }

    const roomId = url.pathname.slice(1).split("/")[0];
    if (!roomId) {
      return new Response("Missing model room id", {
        status: 400,
        headers: corsHeaders,
      });
    }

    const id = env.MODEL_ROOM.idFromName(roomId);
    const stub = env.MODEL_ROOM.get(id);

    const headers = new Headers(request.headers);
    headers.set("X-Blocks-Room-Id", roomId);

    return stub.fetch(new Request(request, { headers }));
  },
};

export default worker;
