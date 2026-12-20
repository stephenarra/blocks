import type { ZodIssue } from "zod";
import {
  CONTENT_PACK_SCHEMA_VERSION,
  ContentPackManifestSchema,
  ContentPackValidationError,
  type ContentPack,
  type ContentPackDescriptor,
  type ContentPackDomain,
  type ContentPackManifest,
  type ContentPackValidationIssue,
  type ContentPackValidationResult,
} from "./schema";
import { isValidVersionRange, satisfiesVersionRange } from "./version";

const zodPath = (path: readonly (string | number)[]): string | undefined =>
  path.length > 0 ? path.join(".") : undefined;

const manifestIssuesFromZod = (issues: readonly ZodIssue[]): ContentPackValidationIssue[] =>
  issues.map((issue) => ({
    code: "manifest_invalid",
    message: issue.message,
    ...(zodPath(issue.path) ? { path: `manifest.${zodPath(issue.path)}` } : { path: "manifest" }),
  }));

const payloadIssuesFromZod = (issues: readonly ZodIssue[]): ContentPackValidationIssue[] =>
  issues.map((issue) => ({
    code: "payload_invalid",
    message: issue.message,
    ...(zodPath(issue.path) ? { path: `data.${zodPath(issue.path)}` } : { path: "data" }),
  }));

export const validatePackDependencies = (
  manifest: Pick<ContentPackManifest, "id" | "dependencies">,
  available: readonly ContentPackDescriptor[] = []
): ContentPackValidationIssue[] => {
  const dependencies = manifest.dependencies ?? [];
  if (dependencies.length === 0) return [];

  const issues: ContentPackValidationIssue[] = [];
  const availableById = new Map<string, ContentPackDescriptor>();
  for (const entry of available) {
    if (!availableById.has(entry.id)) availableById.set(entry.id, entry);
  }

  const seen = new Set<string>();
  for (const dependency of dependencies) {
    if (dependency.id === manifest.id) {
      issues.push({
        code: "dependency_self",
        message: `Pack "${manifest.id}" cannot depend on itself`,
        path: "manifest.dependencies",
        packId: manifest.id,
        dependencyId: dependency.id,
      });
      continue;
    }
    if (seen.has(dependency.id)) {
      issues.push({
        code: "dependency_duplicate",
        message: `Dependency "${dependency.id}" is declared more than once`,
        path: "manifest.dependencies",
        packId: manifest.id,
        dependencyId: dependency.id,
      });
      continue;
    }
    seen.add(dependency.id);

    if (!isValidVersionRange(dependency.version)) {
      issues.push({
        code: "dependency_invalid",
        message: `Dependency "${dependency.id}" has an invalid version range "${dependency.version}"`,
        path: "manifest.dependencies",
        packId: manifest.id,
        dependencyId: dependency.id,
      });
      continue;
    }

    const found = availableById.get(dependency.id);
    if (!found) {
      if (!dependency.optional) {
        issues.push({
          code: "dependency_missing",
          message: `Missing required content pack "${dependency.id}" (${dependency.version})`,
          path: "manifest.dependencies",
          packId: manifest.id,
          dependencyId: dependency.id,
        });
      }
      continue;
    }

    if (!satisfiesVersionRange(found.version, dependency.version)) {
      issues.push({
        code: "dependency_incompatible",
        message: `Pack "${dependency.id}" ${found.version} does not satisfy ${dependency.version}`,
        path: "manifest.dependencies",
        packId: manifest.id,
        dependencyId: dependency.id,
      });
    }
  }

  return issues;
};

export const validateContentPackDependencyGraph = (
  packs: readonly Pick<ContentPack, "manifest">[],
  external: readonly ContentPackDescriptor[] = []
): ContentPackValidationIssue[] => {
  const issues: ContentPackValidationIssue[] = [];
  const byId = new Map<string, ContentPackManifest>();
  for (const pack of packs) {
    if (byId.has(pack.manifest.id)) {
      issues.push({
        code: "pack_duplicate",
        message: `Content pack "${pack.manifest.id}" appears more than once`,
        packId: pack.manifest.id,
      });
      continue;
    }
    byId.set(pack.manifest.id, pack.manifest);
  }

  const externalById = new Map<string, ContentPackDescriptor>();
  for (const entry of external) {
    if (!externalById.has(entry.id)) externalById.set(entry.id, entry);
  }

  const available = [
    ...external,
    ...[...byId.values()].map((manifest) => ({
      id: manifest.id,
      version: manifest.version,
    })),
  ];

  for (const manifest of byId.values()) {
    issues.push(...validatePackDependencies(manifest, available));
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const reported = new Set<string>();

  const visit = (id: string, stack: string[]) => {
    if (visited.has(id)) return;
    if (visiting.has(id)) {
      const index = stack.indexOf(id);
      const cycle = [...stack.slice(index), id];
      const key = [...cycle].sort().join("|");
      if (!reported.has(key)) {
        reported.add(key);
        issues.push({
          code: "dependency_cycle",
          message: `Circular content pack dependency: ${cycle.join(" -> ")}`,
          packId: id,
          dependencyId: cycle[cycle.length - 2],
        });
      }
      return;
    }
    visiting.add(id);
    stack.push(id);
    const manifest = byId.get(id);
    for (const dependency of manifest?.dependencies ?? []) {
      if (byId.has(dependency.id)) visit(dependency.id, stack);
    }
    stack.pop();
    visiting.delete(id);
    visited.add(id);
  };

  for (const id of byId.keys()) visit(id, []);
  return issues;
};

export interface ValidateContentPackOptions<TData = unknown> {
  domain: ContentPackDomain<TData>;
  available?: readonly ContentPackDescriptor[];
}

export const validateContentPack = <TData = unknown>(
  raw: unknown,
  options: ValidateContentPackOptions<TData>
): ContentPackValidationResult<TData> => {
  const issues: ContentPackValidationIssue[] = [];
  const rawRecord =
    raw && typeof raw === "object"
      ? (raw as Record<string, unknown>)
      : undefined;
  const rawManifest =
    rawRecord && typeof rawRecord.manifest === "object"
      ? (rawRecord.manifest as Record<string, unknown>)
      : undefined;

  if (
    rawManifest &&
    rawManifest.schemaVersion !== undefined &&
    rawManifest.schemaVersion !== CONTENT_PACK_SCHEMA_VERSION
  ) {
    issues.push({
      code: "unsupported_schema_version",
      message: `Unsupported content pack schema version ${String(rawManifest.schemaVersion)}; expected ${CONTENT_PACK_SCHEMA_VERSION}`,
      path: "manifest.schemaVersion",
      ...(typeof rawManifest.id === "string" ? { packId: rawManifest.id } : {}),
    });
  }

  const parsedManifest = ContentPackManifestSchema.safeParse(rawRecord?.manifest);
  if (!parsedManifest.success) {
    issues.push(...manifestIssuesFromZod(parsedManifest.error.issues));
    return { ok: false, issues };
  }
  const manifest = parsedManifest.data;

  if (manifest.domain !== options.domain.id) {
    issues.push({
      code: "domain_mismatch",
      message: `Pack "${manifest.id}" targets domain "${manifest.domain}", not "${options.domain.id}"`,
      path: "manifest.domain",
      packId: manifest.id,
    });
  }

  issues.push(...validatePackDependencies(manifest, options.available));

  const parsedData = options.domain.dataSchema.safeParse(rawRecord?.data);
  if (!parsedData.success) {
    issues.push(...payloadIssuesFromZod(parsedData.error.issues));
    return { ok: false, issues };
  }
  const data = parsedData.data;

  if (options.domain.validate) {
    try {
      const domainIssues = options.domain.validate(data, { manifest });
      if (domainIssues && domainIssues.length > 0) {
        issues.push(...domainIssues);
      }
    } catch (error) {
      issues.push({
        code: "domain_invalid",
        message: error instanceof Error ? error.message : String(error),
        packId: manifest.id,
      });
    }
  }

  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    pack: { manifest, data },
    issues: [],
  };
};

export const loadContentPack = <TData = unknown>(
  raw: unknown,
  options: ValidateContentPackOptions<TData>
): ContentPack<TData> => {
  const result = validateContentPack(raw, options);
  if (!result.ok) {
    throw new ContentPackValidationError(result.issues);
  }
  return result.pack;
};

export const parseContentPackJson = <TData = unknown>(
  json: string,
  options: ValidateContentPackOptions<TData>
): ContentPack<TData> => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (error) {
    throw new ContentPackValidationError([
      {
        code: "invalid_json",
        message: error instanceof Error ? error.message : "Invalid JSON",
      },
    ]);
  }
  return loadContentPack(parsed, options);
};

export const isContentPackDescriptor = (
  value: unknown
): value is ContentPackDescriptor => {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return typeof record.id === "string" && typeof record.version === "string";
};
