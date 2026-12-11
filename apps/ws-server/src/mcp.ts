import { describeCatalogForLLM } from "@blocks/core";
import {
  authorizeMcpRequest,
  MCP_CORS_HEADERS,
  type McpPrincipal,
} from "./auth";
import type { Env } from "./model-room";

const SUPPORTED_PROTOCOL_VERSIONS = new Set(["2025-03-26", "2024-11-05"]);
const DEFAULT_PROTOCOL_VERSION = "2025-03-26";

interface JsonRpcRequest {
  jsonrpc?: unknown;
  id?: string | number | null;
  method?: unknown;
  params?: unknown;
}

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

const jsonRpcResult = (
  id: string | number | null,
  result: unknown
): JsonRpcResponse => ({
  jsonrpc: "2.0",
  id,
  result,
});

const jsonRpcError = (
  id: string | number | null,
  code: number,
  message: string,
  data?: unknown
): JsonRpcResponse => ({
  jsonrpc: "2.0",
  id,
  error: {
    code,
    message,
    ...(data !== undefined ? { data } : {}),
  },
});

const jsonHttpResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...MCP_CORS_HEADERS,
    },
  });

const mcpTextResult = (payload: unknown, isError = false) => ({
  content: [
    {
      type: "text",
      text:
        typeof payload === "string"
          ? payload
          : JSON.stringify(payload, null, 2),
    },
  ],
  ...(isError ? { isError: true } : {}),
});

const roomIdProperty = (boundRoomId: string | null) => ({
  type: "string",
  description: boundRoomId
    ? `Target Blocks room/model ID. Optional here because this endpoint defaults to "${boundRoomId}".`
    : "Target Blocks room/model ID (from list_models, create_model, or Studio URL /m/<roomId>/edit).",
});

const VILLAGE_COMMAND_TYPES = [
  "paint_terrain",
  "draw_path",
  "draw_wall",
  "place_building",
  "update_building",
  "remove_building",
  "paint_foliage",
  "set_time_of_day",
  "set_mode",
  "load_preset",
] as const;

const buildToolsList = (boundRoomId: string | null) => {
  const roomSuffix = boundRoomId ? ` (defaults to room "${boundRoomId}")` : "";
  const maybeRoomRequired = (extra: string[]) =>
    boundRoomId ? extra : ["roomId", ...extra];

  return [
    {
      name: "get_catalog",
      description:
        "Return Blocks coordinate conventions, shape orientations (wedge/stairs/arch), copy-pasteable Command examples (fill_box/erase_box/paint_box/add_parts/set_environment/set_hero_camera), part kinds, materials, curated palette families (toy, plaster, harbor, night — prefer those swatches over arbitrary hexes), Q = 0.25 proportion presets (Brick, Plate, Slab, Panel, Post, Beam, Arch, Slope) with optional scale, environments (sunlit diorama default, harbor, studio, toybox, night), and optional decals/behaviors/stamps.",
      inputSchema: {
        type: "object",
        properties: {
          category: {
            type: "string",
            enum: ["shape", "functional", "circuit", "decor"],
            description:
              "Optional filter to return only one part category (keeps output compact).",
          },
          includeStamps: {
            type: "boolean",
            description: "Include stamp catalog (default true unless category is set).",
          },
          includeDecals: {
            type: "boolean",
            description: "Include decal catalog (default true unless category is set).",
          },
          includeBehaviors: {
            type: "boolean",
            description: "Include behavior catalog (default true unless category is set).",
          },
        },
        additionalProperties: false,
      },
    },
    {
      name: "list_models",
      description:
        "List Blocks models owned by the authenticated user account, ordered most-recently-updated first, with id, name, updatedAt, published status, Studio editUrl, and mcpUrl. Call this first when editing an existing model.",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
    },
    {
      name: "create_model",
      description:
        "Create a brand-new empty Blocks model owned by the authenticated user account (requires an account-wide blk_... MCP key). Only call this when the user explicitly asks for a new model; otherwise call list_models first to edit an existing model.",
      inputSchema: {
        type: "object",
        properties: {
          name: {
            type: "string",
            maxLength: 64,
            description: 'Optional initial model name (default "Untitled").',
          },
        },
        additionalProperties: false,
      },
    },
    {
      name: "read_scene",
      description: `Read a compact LLM-friendly summary of a live Blocks room${roomSuffix}: layers, palette summary, wires, assemblies, occupied bounds, and (when small or requested) compact parts.`,
      inputSchema: {
        type: "object",
        properties: {
          roomId: roomIdProperty(boundRoomId),
          includeParts: {
            type: "string",
            enum: ["auto", "all", "none"],
            description:
              'Controls whether individual parts are returned. "auto" includes parts up to maxParts (default 250).',
          },
          maxParts: {
            type: "integer",
            minimum: 0,
            description: "Override auto-inclusion part limit (default 250).",
          },
          layer: {
            type: "string",
            description: 'Optional layer ID filter (e.g. "layer_1").',
          },
        },
        required: maybeRoomRequired([]),
        additionalProperties: false,
      },
    },
    {
      name: "query_bounds",
      description: `Query parts and connected wires inside an axis-aligned 3D bounding box [min, max] in a live Blocks room${roomSuffix}.`,
      inputSchema: {
        type: "object",
        properties: {
          roomId: roomIdProperty(boundRoomId),
          min: {
            type: "array",
            items: { type: "number" },
            minItems: 3,
            maxItems: 3,
            description: "Minimum corner [x, y, z].",
          },
          max: {
            type: "array",
            items: { type: "number" },
            minItems: 3,
            maxItems: 3,
            description: "Maximum corner [x, y, z].",
          },
          visibleOnly: {
            type: "boolean",
            description: "Exclude hidden layers (default true).",
          },
          maxParts: {
            type: "integer",
            minimum: 1,
            description: "Max matching parts to return (default 500).",
          },
        },
        required: maybeRoomRequired(["min", "max"]),
        additionalProperties: false,
      },
    },
    {
      name: "list_layers",
      description: `List ordered layers and part counts in a live Blocks room${roomSuffix}.`,
      inputSchema: {
        type: "object",
        properties: {
          roomId: roomIdProperty(boundRoomId),
        },
        required: maybeRoomRequired([]),
        additionalProperties: false,
      },
    },
    {
      name: "inspect_diagnostics",
      description: `Check a live Blocks room${roomSuffix} for floating/ungrounded parts (structural.groundedPartCount, floatingPartCount, componentCount, floatingSample) and, when vehicle/functional parts exist, center of mass, stability, thrust balance, and Physics Coach suggestions.`,
      inputSchema: {
        type: "object",
        properties: {
          roomId: roomIdProperty(boundRoomId),
        },
        required: maybeRoomRequired([]),
        additionalProperties: false,
      },
    },
    {
      name: "dispatch_commands",
      description: `Validate and apply 1..200 @blocks/core Command objects atomically to a live Blocks room${roomSuffix}. Broadcasts immediately to connected Studio browsers and updates the AI 3D cursor. Optional scale on add_parts, fill_box, and fill_sphere uses the Q = 0.25 presets (Brick, Plate, Slab, Panel, Post, Beam, Arch, Slope). Prefer curated palette swatches (toy, plaster, harbor, night). set_environment accepts sunlit diorama (default), harbor, studio, toybox, or night.`,
      inputSchema: {
        type: "object",
        properties: {
          roomId: roomIdProperty(boundRoomId),
          commands: {
            type: "array",
            minItems: 1,
            maxItems: 200,
            description:
              "Array of @blocks/core Command objects (add_parts, fill_box, fill_sphere, update_parts, remove_parts, paint_box, erase_box, add_wire, add_layer, set_environment, etc.). Optional scale on add_parts / fill_box / fill_sphere uses Q = 0.25 presets (Brick, Plate, Slab, Panel, Post, Beam, Arch, Slope). set_environment: sunlit diorama (default), harbor, studio, toybox, or night. Call get_catalog for schemas and palette swatches (toy, plaster, harbor, night).",
            items: {
              type: "object",
              properties: {
                type: { type: "string" },
              },
              required: ["type"],
              additionalProperties: true,
            },
          },
          actor: {
            type: "object",
            description: "Optional AI cursor identity shown in connected browsers.",
            properties: {
              name: { type: "string" },
              color: { type: "string" },
            },
            additionalProperties: false,
          },
          showCursor: {
            type: "boolean",
            description:
              "Update live AI awareness cursor at the last modified part (default true).",
          },
          flush: {
            type: "boolean",
            description:
              "Force immediate snapshot flush to Postgres after applying commands (default false; DO alarm flushes automatically).",
          },
        },
        required: maybeRoomRequired(["commands"]),
        additionalProperties: false,
      },
    },
    {
      name: "set_cursor",
      description: `Move or clear the live AI awareness 3D cursor/avatar inside a Blocks room${roomSuffix} without modifying scene blocks.`,
      inputSchema: {
        type: "object",
        properties: {
          roomId: roomIdProperty(boundRoomId),
          position: {
            type: "array",
            items: { type: "number" },
            minItems: 3,
            maxItems: 3,
            description: "Cursor world grid position [x, y, z].",
          },
          name: {
            type: "string",
            description: "Display name (defaults to your account AI label).",
          },
          color: {
            type: "string",
            description: 'Hex cursor color (default "#8B5CF6").',
          },
          partKind: {
            type: "string",
            description: 'Ghost part shape (default "cube").',
          },
          mode: {
            type: "string",
            enum: [
              "draw",
              "select",
              "erase",
              "color",
              "bucket",
              "extrude",
              "sphere",
              "stamp",
              "wire",
            ],
            description: 'Tool mode preview (default "draw").',
          },
          partRotation: {
            type: "array",
            items: { type: "integer", minimum: 0, maximum: 3 },
            minItems: 3,
            maxItems: 3,
          },
          detailScale: {
            type: "number",
            enum: [1, 0.5, 0.25],
          },
          clear: {
            type: "boolean",
            description: "Set true to hide/clear the AI awareness cursor.",
          },
        },
        required: maybeRoomRequired([]),
        additionalProperties: false,
      },
    },
    {
      name: "inspect_village",
      description: `Inspect a live Cozy Village room${roomSuffix} (the room id from /village/<roomId>). Returns a compact semantic summary, live diagnostics (bridges, gates, disconnected buildings, bottlenecks), and copy-pasteable VillageCommand examples. Initializes a starter meadow island when the room has no village yet.`,
      inputSchema: {
        type: "object",
        properties: {
          roomId: roomIdProperty(boundRoomId),
        },
        required: maybeRoomRequired([]),
        additionalProperties: false,
      },
    },
    {
      name: "apply_village_commands",
      description: `Validate and apply 1..200 VillageCommands to a live Cozy Village room${roomSuffix} (the room id from /village/<roomId>) and broadcast each change to connected players. Commands: paint_terrain {cells:[{gx,gz}], terrain:water|meadow|hill, elevation?:0|1|2|3}, draw_path {cells, erase?}, draw_wall {cells, erase?}, place_building {gx, gz, kind:cottage|market|mill|tower, color:terracotta|sage|ochre|harbor, floors?:1|2|3, roofStyle?:gable|hip|cone, rotation?:0|1|2|3, id?}, update_building {id, kind?, color?, floors?, roofStyle?, rotation?}, remove_building {id}, paint_foliage {cells, foliage:none|trees|flowers}, set_time_of_day {timeOfDay:day|dusk}, set_mode {mode:sandbox|flow}, load_preset {preset:meadow_island|twin_rivers|harbor_cove|hilltop_keep}. Grid is 20×20 with gx/gz in 0..19. A path on water is a stone bridge. A path across a wall carves a gate. Call inspect_village first for the live summary and commandExamples.`,
      inputSchema: {
        type: "object",
        properties: {
          roomId: roomIdProperty(boundRoomId),
          commands: {
            type: "array",
            minItems: 1,
            maxItems: 200,
            description:
              "VillageCommand objects. See this tool's description for fields. Call inspect_village for copy-pasteable commandExamples.",
            items: {
              type: "object",
              properties: {
                type: { type: "string", enum: [...VILLAGE_COMMAND_TYPES] },
              },
              required: ["type"],
              additionalProperties: true,
            },
          },
        },
        required: maybeRoomRequired(["commands"]),
        additionalProperties: false,
      },
    },
    {
      name: "get_room_status",
      description: `Check connected WebSocket count, dirty/flush state, byte size, and part count for a live Blocks room${roomSuffix}.`,
      inputSchema: {
        type: "object",
        properties: {
          roomId: roomIdProperty(boundRoomId),
        },
        required: maybeRoomRequired([]),
        additionalProperties: false,
      },
    },
  ];
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const READ_TOOL_TO_DO_ACTION: Record<string, string> = {
  read_scene: "read_scene",
  query_bounds: "query_bounds",
  list_layers: "list_layers",
  inspect_diagnostics: "inspect_diagnostics",
  get_room_status: "room_status",
};

const WRITE_TOOL_TO_DO_ACTION: Record<string, string> = {
  dispatch_commands: "dispatch_commands",
  set_cursor: "set_cursor",
};

const callRoomAction = async (
  env: Env,
  roomId: string,
  action: string,
  params: Record<string, unknown>
): Promise<{ ok: boolean; status: number; data: unknown }> => {
  const secret = env.SYNC_API_SECRET?.trim();
  if (!secret) {
    return {
      ok: false,
      status: 503,
      data: { error: "Sync API secret is not configured" },
    };
  }

  const stub = env.MODEL_ROOM.get(env.MODEL_ROOM.idFromName(roomId));
  const res = await stub.fetch(
    new Request(
      `https://internal/${encodeURIComponent(roomId)}/mcp-action`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${secret}`,
        },
        body: JSON.stringify({ action, params }),
      }
    )
  );

  let data: unknown;
  try {
    data = await res.json();
  } catch {
    data = { error: await res.text() };
  }

  return { ok: res.ok, status: res.status, data };
};

const callRoomPath = async (
  env: Env,
  roomId: string,
  path: string,
  init: { method: "GET" | "POST"; body?: unknown }
): Promise<{ ok: boolean; status: number; data: unknown }> => {
  const secret = env.SYNC_API_SECRET?.trim();
  if (!secret) {
    return {
      ok: false,
      status: 503,
      data: { error: "Sync API secret is not configured" },
    };
  }

  const stub = env.MODEL_ROOM.get(env.MODEL_ROOM.idFromName(roomId));
  const res = await stub.fetch(
    new Request(
      `https://internal/${encodeURIComponent(roomId)}/${path.replace(/^\//, "")}`,
      {
        method: init.method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${secret}`,
        },
        ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      }
    )
  );

  let data: unknown;
  try {
    data = await res.json();
  } catch {
    data = { error: await res.text() };
  }

  return { ok: res.ok, status: res.status, data };
};

interface InternalModelSummary {
  id: string;
  name: string;
  published: boolean;
  createdAt?: string;
  updatedAt?: string;
}

const formatModelWithLinks = (
  model: InternalModelSummary,
  webAppUrl: string,
  workerOrigin: string
) => {
  const path = `/m/${encodeURIComponent(model.id)}/edit`;
  return {
    ...model,
    editUrl: webAppUrl ? `${webAppUrl}${path}` : path,
    mcpUrl: `${workerOrigin}/${encodeURIComponent(model.id)}/mcp`,
  };
};

const callInternalModelsApi = async (
  env: Env,
  payload:
    | { action: "list"; userId: string; scopedModelId: string | null }
    | {
        action: "create";
        userId: string;
        scopedModelId: string | null;
        name?: string;
      }
): Promise<{ ok: boolean; status: number; data: unknown }> => {
  const webAppUrl = env.WEB_APP_URL?.trim().replace(/\/$/, "");
  const syncSecret = env.SYNC_API_SECRET?.trim();
  if (!webAppUrl || !syncSecret) {
    return {
      ok: false,
      status: 503,
      data: {
        error: "Account model tools require WEB_APP_URL and SYNC_API_SECRET.",
      },
    };
  }

  try {
    const res = await fetch(`${webAppUrl}/api/internal/mcp/models`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${syncSecret}`,
      },
      body: JSON.stringify(payload),
    });

    let data: unknown;
    try {
      data = await res.json();
    } catch {
      data = { error: await res.text() };
    }
    return { ok: res.ok, status: res.status, data };
  } catch {
    return {
      ok: false,
      status: 502,
      data: { error: "Failed to reach web app models API" },
    };
  }
};

const resolveRoomId = (
  args: Record<string, unknown>,
  boundRoomId: string | null,
  request: Request,
  requestUrl: URL
): string | null => {
  const argRoom = typeof args.roomId === "string" ? args.roomId.trim() : "";
  if (argRoom) return argRoom;
  if (boundRoomId) return boundRoomId;
  const headerRoom = request.headers.get("X-Blocks-Room-Id")?.trim();
  if (headerRoom) return headerRoom;
  const queryRoom = requestUrl.searchParams.get("roomId")?.trim();
  if (queryRoom) return queryRoom;
  return null;
};

const authorizeRoomTool = async (
  request: Request,
  env: Env,
  principal: McpPrincipal,
  boundRoomId: string | null,
  roomId: string,
  access: "read" | "write"
): Promise<{ ok: true } | { ok: false; error: string }> => {
  if (principal.kind === "admin") {
    return { ok: true };
  }

  if (roomId === boundRoomId) {
    if (access === "read") {
      return { ok: true };
    }
    if (principal.role === "owner") {
      return { ok: true };
    }
    if (principal.role === "reader") {
      return { ok: false, error: "Only the model owner can edit this room" };
    }
  }

  const check = await authorizeMcpRequest(request, env, { roomId, access });
  if (!check.ok) {
    return { ok: false, error: check.error };
  }
  return { ok: true };
};

const getDefaultActorName = (principal: McpPrincipal): string => {
  if (principal.kind === "user") {
    if (principal.userName) return `${principal.userName} (AI)`;
    if (principal.tokenName) return principal.tokenName;
  }
  return "AI Co-Builder";
};

const handleSingleRpc = async (
  msg: JsonRpcRequest,
  request: Request,
  requestUrl: URL,
  env: Env,
  boundRoomId: string | null,
  principal: McpPrincipal
): Promise<JsonRpcResponse | null> => {
  const hasId =
    msg.id !== undefined && msg.id !== null
      ? true
      : Object.prototype.hasOwnProperty.call(msg, "id");
  const id = hasId ? (msg.id as string | number | null) : null;

  if (
    typeof msg !== "object" ||
    msg === null ||
    msg.jsonrpc !== "2.0" ||
    typeof msg.method !== "string"
  ) {
    return hasId ? jsonRpcError(id, -32600, "Invalid Request") : null;
  }

  const method = msg.method;
  const params =
    msg.params && typeof msg.params === "object"
      ? (msg.params as Record<string, unknown>)
      : {};

  // JSON-RPC notifications (no id) require no response payload
  if (!hasId) {
    return null;
  }

  switch (method) {
    case "initialize": {
      const requestedVersion =
        typeof params.protocolVersion === "string"
          ? params.protocolVersion
          : "";
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(requestedVersion)
        ? requestedVersion
        : DEFAULT_PROTOCOL_VERSION;

      const roomHint = boundRoomId
        ? ` This endpoint is pre-bound to room "${boundRoomId}", so roomId is optional in tool calls.`
        : " Call `list_models` first to find the user's existing/most-recent model; only call `create_model` when the user explicitly asks for a new model.";

      return jsonRpcResult(id, {
        protocolVersion,
        capabilities: {
          tools: { listChanged: false },
          resources: { listChanged: false },
        },
        serverInfo: {
          name: "blocks-mcp",
          version: "0.3.0",
        },
        instructions:
          'Blocks MCP builds live in collaborative 3D Yjs rooms. Grid rules: +Y is up, ground plane is y=-0.5, standard 1x1x1 blocks sit on INTEGER centers (floor blocks at y=0), default layer is "layer_1", and fill_box / erase_box / paint_box accept inclusive integer `from: [x,y,z]` and `to: [x,y,z]` corners so they align exactly with add_parts. Proportion quantum Q = 0.25 with presets Brick, Plate, Slab, Panel, Post, Beam, Arch, and Slope; optional `scale` on add_parts, fill_box, and fill_sphere. Prefer curated palette swatches from get_catalog families toy, plaster, harbor, and night over arbitrary hexes. Environments: sunlit diorama (default), harbor, studio, toybox, and night. Workflow: 1) Call `get_catalog` once for copy-pasteable commandExamples, shapeOrientations (wedge/stairs/arch), part kinds, palettes, proportion presets, and environments. 2) Call `dispatch_commands` to apply batches atomically live to connected browsers. 3) Call `inspect_diagnostics` to verify grounding/floating parts (`structural.floatingPartCount`, `floatingSample`) and vehicle physics when applicable. Cozy Village rooms (/village/<roomId>) use `inspect_village` for a semantic summary, bridge/gate/disconnect diagnostics, and commandExamples, then `apply_village_commands` to paint terrain, paths, walls, buildings, and foliage live for connected players.' +
          roomHint,
      });
    }

    case "ping":
      return jsonRpcResult(id, {});

    case "tools/list":
      return jsonRpcResult(id, { tools: buildToolsList(boundRoomId) });

    case "tools/call": {
      const toolName = typeof params.name === "string" ? params.name : "";
      if (!toolName) {
        return jsonRpcError(id, -32602, "Missing tool name");
      }

      const args =
        params.arguments && typeof params.arguments === "object"
          ? (params.arguments as Record<string, unknown>)
          : {};

      if (toolName === "get_catalog") {
        const category =
          args.category === "shape" ||
          args.category === "functional" ||
          args.category === "circuit" ||
          args.category === "decor"
            ? args.category
            : undefined;
        return jsonRpcResult(
          id,
          mcpTextResult(
            describeCatalogForLLM({
              category,
              includeStamps:
                typeof args.includeStamps === "boolean"
                  ? args.includeStamps
                  : undefined,
              includeDecals:
                typeof args.includeDecals === "boolean"
                  ? args.includeDecals
                  : undefined,
              includeBehaviors:
                typeof args.includeBehaviors === "boolean"
                  ? args.includeBehaviors
                  : undefined,
            })
          )
        );
      }

      const webAppUrl = env.WEB_APP_URL?.trim().replace(/\/$/, "") || "";

      if (toolName === "list_models") {
        if (principal.kind !== "user") {
          return jsonRpcResult(
            id,
            mcpTextResult(
              "list_models requires a user MCP key (blk_...). Create one from your Blocks Dashboard or model Share menu.",
              true
            )
          );
        }

        const res = await callInternalModelsApi(env, {
          action: "list",
          userId: principal.userId,
          scopedModelId: principal.scopedModelId,
        });
        if (!res.ok) {
          return jsonRpcResult(id, mcpTextResult(res.data, true));
        }

        const rawModels = Array.isArray(
          (res.data as { models?: unknown }).models
        )
          ? (res.data as { models: InternalModelSummary[] }).models
          : [];
        return jsonRpcResult(
          id,
          mcpTextResult({
            models: rawModels.map((m, index) => ({
              ...formatModelWithLinks(m, webAppUrl, requestUrl.origin),
              ...(index === 0 ? { mostRecent: true } : {}),
            })),
          })
        );
      }

      if (toolName === "create_model") {
        if (principal.kind !== "user") {
          return jsonRpcResult(
            id,
            mcpTextResult(
              "create_model requires an account-wide user MCP key (blk_...). Create one from your Blocks Dashboard.",
              true
            )
          );
        }

        const name =
          typeof args.name === "string" && args.name.trim()
            ? args.name.trim()
            : undefined;
        const res = await callInternalModelsApi(env, {
          action: "create",
          userId: principal.userId,
          scopedModelId: principal.scopedModelId,
          ...(name ? { name } : {}),
        });
        if (!res.ok) {
          return jsonRpcResult(id, mcpTextResult(res.data, true));
        }

        const model = (res.data as { model?: InternalModelSummary }).model;
        if (!model) {
          return jsonRpcResult(id, mcpTextResult(res.data, true));
        }
        return jsonRpcResult(
          id,
          mcpTextResult({
            model: formatModelWithLinks(model, webAppUrl, requestUrl.origin),
          })
        );
      }

      if (
        toolName === "inspect_village" ||
        toolName === "apply_village_commands"
      ) {
        const roomId = resolveRoomId(args, boundRoomId, request, requestUrl);
        if (!roomId) {
          return jsonRpcResult(
            id,
            mcpTextResult(
              "Missing roomId. Pass `roomId` in tool arguments, connect to `/<roomId>/mcp`, or send `X-Blocks-Room-Id` header.",
              true
            )
          );
        }

        const access = toolName === "apply_village_commands" ? "write" : "read";
        const authCheck = await authorizeRoomTool(
          request,
          env,
          principal,
          boundRoomId,
          roomId,
          access
        );
        if (!authCheck.ok) {
          return jsonRpcResult(id, mcpTextResult(authCheck.error, true));
        }

        if (toolName === "inspect_village") {
          const result = await callRoomPath(env, roomId, "_mcp/village", {
            method: "GET",
          });
          if (!result.ok || !isRecord(result.data)) {
            return jsonRpcResult(id, mcpTextResult(result.data, true));
          }
          const description = isRecord(result.data.description)
            ? result.data.description
            : {};
          return jsonRpcResult(
            id,
            mcpTextResult({
              roomId,
              description,
              diagnostics: result.data.diagnostics ?? null,
              commandExamples: Array.isArray(description.commandExamples)
                ? description.commandExamples
                : [],
            })
          );
        }

        const commands = args.commands;
        if (
          !Array.isArray(commands) ||
          commands.length < 1 ||
          commands.length > 200
        ) {
          return jsonRpcResult(
            id,
            mcpTextResult(
              {
                error:
                  "Invalid commands: expected a non-empty array of 1..200 village commands",
              },
              true
            )
          );
        }

        const result = await callRoomPath(
          env,
          roomId,
          "_mcp/village/commands",
          {
            method: "POST",
            body: { commands },
          }
        );
        return jsonRpcResult(
          id,
          mcpTextResult(
            result.ok && isRecord(result.data)
              ? { roomId, ...result.data }
              : result.data,
            !result.ok
          )
        );
      }

      const readAction = READ_TOOL_TO_DO_ACTION[toolName];
      const writeAction = WRITE_TOOL_TO_DO_ACTION[toolName];
      const action = readAction ?? writeAction;
      if (!action) {
        return jsonRpcError(id, -32602, `Unknown tool: ${toolName}`);
      }

      const roomId = resolveRoomId(args, boundRoomId, request, requestUrl);
      if (!roomId) {
        return jsonRpcResult(
          id,
          mcpTextResult(
            "Missing roomId. Pass `roomId` in tool arguments, connect to `/<roomId>/mcp`, or send `X-Blocks-Room-Id` header.",
            true
          )
        );
      }

      const access: "read" | "write" = writeAction ? "write" : "read";
      const authCheck = await authorizeRoomTool(
        request,
        env,
        principal,
        boundRoomId,
        roomId,
        access
      );
      if (!authCheck.ok) {
        return jsonRpcResult(id, mcpTextResult(authCheck.error, true));
      }

      let forwardedArgs = args;
      const defaultActorName = getDefaultActorName(principal);

      if (toolName === "dispatch_commands") {
        const rawActor =
          args.actor && typeof args.actor === "object"
            ? (args.actor as { name?: unknown; color?: unknown })
            : {};
        const hasName =
          typeof rawActor.name === "string" && rawActor.name.trim().length > 0;
        if (!hasName) {
          forwardedArgs = {
            ...args,
            actor: {
              ...rawActor,
              name: defaultActorName,
            },
          };
        }
      } else if (toolName === "set_cursor" && args.clear !== true) {
        const hasName =
          typeof args.name === "string" && args.name.trim().length > 0;
        if (!hasName) {
          forwardedArgs = {
            ...args,
            name: defaultActorName,
          };
        }
      }

      const result = await callRoomAction(env, roomId, action, forwardedArgs);
      return jsonRpcResult(id, mcpTextResult(result.data, !result.ok));
    }

    case "resources/list": {
      const resources: Array<{
        uri: string;
        name: string;
        description: string;
        mimeType: string;
      }> = [
        {
          uri: "blocks://catalog",
          name: "Blocks Catalog",
          description:
            "All Blocks part kinds, materials, decals, behaviors, stamps, coordinate conventions, and command types.",
          mimeType: "application/json",
        },
      ];

      if (boundRoomId) {
        resources.push({
          uri: `blocks://room/${encodeURIComponent(boundRoomId)}/scene`,
          name: `Room ${boundRoomId} Scene`,
          description: `Live scene summary for Blocks room ${boundRoomId}.`,
          mimeType: "application/json",
        });
      }

      return jsonRpcResult(id, { resources });
    }

    case "resources/read": {
      const uri = typeof params.uri === "string" ? params.uri.trim() : "";
      if (!uri) {
        return jsonRpcError(id, -32602, "Missing resource uri");
      }

      if (uri === "blocks://catalog") {
        return jsonRpcResult(id, {
          contents: [
            {
              uri,
              mimeType: "application/json",
              text: JSON.stringify(describeCatalogForLLM(), null, 2),
            },
          ],
        });
      }

      const roomMatch = uri.match(/^blocks:\/\/room\/([^/]+)\/scene$/);
      if (roomMatch?.[1]) {
        const roomId = decodeURIComponent(roomMatch[1]);
        const authCheck = await authorizeRoomTool(
          request,
          env,
          principal,
          boundRoomId,
          roomId,
          "read"
        );
        if (!authCheck.ok) {
          return jsonRpcError(id, -32003, authCheck.error);
        }

        const result = await callRoomAction(env, roomId, "read_scene", {});
        if (!result.ok) {
          return jsonRpcError(
            id,
            -32603,
            "Failed to read room scene",
            result.data
          );
        }
        return jsonRpcResult(id, {
          contents: [
            {
              uri,
              mimeType: "application/json",
              text: JSON.stringify(result.data, null, 2),
            },
          ],
        });
      }

      return jsonRpcError(id, -32602, `Unknown resource URI: ${uri}`);
    }

    default:
      return jsonRpcError(id, -32601, `Method not found: ${method}`);
  }
};

export async function handleMcpRequest(
  request: Request,
  env: Env,
  boundRoomId: string | null
): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: MCP_CORS_HEADERS });
  }

  const auth = await authorizeMcpRequest(request, env, {
    roomId: boundRoomId,
    access: boundRoomId ? "read" : "none",
  });
  if (!auth.ok) {
    return auth.response;
  }

  if (request.method === "DELETE") {
    return new Response(null, { status: 204, headers: MCP_CORS_HEADERS });
  }

  if (request.method !== "POST") {
    return new Response(
      JSON.stringify({
        error: "Method not allowed. Use POST for MCP JSON-RPC requests.",
      }),
      {
        status: 405,
        headers: {
          Allow: "POST, DELETE, OPTIONS",
          "Content-Type": "application/json",
          ...MCP_CORS_HEADERS,
        },
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonHttpResponse(
      jsonRpcError(null, -32700, "Parse error: invalid JSON"),
      400
    );
  }

  const requestUrl = new URL(request.url);

  if (Array.isArray(body)) {
    if (body.length === 0) {
      return jsonHttpResponse(
        jsonRpcError(null, -32600, "Invalid Request: empty batch"),
        400
      );
    }

    const responses: JsonRpcResponse[] = [];
    for (const item of body) {
      const res = await handleSingleRpc(
        (item && typeof item === "object" ? item : {}) as JsonRpcRequest,
        request,
        requestUrl,
        env,
        boundRoomId,
        auth.principal
      );
      if (res) {
        responses.push(res);
      }
    }

    if (responses.length === 0) {
      return new Response(null, { status: 202, headers: MCP_CORS_HEADERS });
    }
    return jsonHttpResponse(responses, 200);
  }

  if (!body || typeof body !== "object") {
    return jsonHttpResponse(
      jsonRpcError(null, -32600, "Invalid Request"),
      400
    );
  }

  const response = await handleSingleRpc(
    body as JsonRpcRequest,
    request,
    requestUrl,
    env,
    boundRoomId,
    auth.principal
  );

  if (!response) {
    return new Response(null, { status: 202, headers: MCP_CORS_HEADERS });
  }

  return jsonHttpResponse(response, 200);
}
