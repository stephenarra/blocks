import { ModelRoom, type Env as ModelRoomEnv } from "./model-room";
import { GameRoom, type GameRoomEnv } from "./game-room";
import { DefenseRoom, type DefenseRoomEnv } from "./defense-room";
import { normalizeRoomCode } from "@blocks/core";

export { ModelRoom, GameRoom, DefenseRoom };

type Env = ModelRoomEnv & GameRoomEnv & DefenseRoomEnv;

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

    const segments = url.pathname.slice(1).split("/").filter(Boolean);
    const first = segments[0];
    if (!first) {
      return new Response("Missing model room id", {
        status: 400,
        headers: corsHeaders,
      });
    }

    // Multiplayer GameRoom route: /play/<4-letter-code>[/status]
    if (first === "play") {
      const code = normalizeRoomCode(segments[1] ?? "");
      if (!code) {
        return new Response("Missing game room code", {
          status: 400,
          headers: corsHeaders,
        });
      }
      const id = env.GAME_ROOM.idFromName(code);
      const stub = env.GAME_ROOM.get(id);
      return stub.fetch(request);
    }

    // Authoritative Tower Defense route: /defense/<room-code>[/status]
    if (first === "defense") {
      const code = normalizeRoomCode(segments[1] ?? "");
      if (!code) {
        return new Response("Missing defense room code", {
          status: 400,
          headers: corsHeaders,
        });
      }
      const id = env.DEFENSE_ROOM.idFromName(code);
      const stub = env.DEFENSE_ROOM.get(id);
      return stub.fetch(request);
    }

    const id = env.MODEL_ROOM.idFromName(first);
    const stub = env.MODEL_ROOM.get(id);

    return stub.fetch(request);
  },
};

export default worker;
