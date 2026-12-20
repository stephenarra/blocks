import { z } from "zod";
import type { Registry, RegistryScope } from "../registry";
import {
  isValidSemVer,
  isValidVersionRange,
} from "./version";

export const CONTENT_PACK_SCHEMA_VERSION = 1 as const;
export const CONTENT_PACK_ID_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/;

export const ContentPackIdSchema = z
  .string()
  .min(1)
  .max(96)
  .regex(
    CONTENT_PACK_ID_PATTERN,
    "Pack ids use lowercase letters, digits, dots, dashes, or underscores"
  );

export const ContentPackDependencySchema = z
  .object({
    id: ContentPackIdSchema,
    version: z
      .string()
      .min(1)
      .refine(isValidVersionRange, "Expected a valid semver range"),
    optional: z.boolean().optional(),
  })
  .strict();
export type ContentPackDependency = z.infer<
  typeof ContentPackDependencySchema
>;

export const ContentPackManifestSchema = z
  .object({
    schemaVersion: z.literal(CONTENT_PACK_SCHEMA_VERSION),
    id: ContentPackIdSchema,
    name: z.string().trim().min(1).max(120),
    version: z
      .string()
      .min(1)
      .refine(isValidSemVer, "Expected a semantic version like 1.2.0"),
    domain: ContentPackIdSchema,
    description: z.string().trim().min(1).max(1000).optional(),
    author: z.string().trim().min(1).max(120).optional(),
    dependencies: z.array(ContentPackDependencySchema).max(64).optional(),
    tags: z.array(ContentPackIdSchema).max(32).optional(),
  })
  .strict();
export type ContentPackManifest = z.infer<
  typeof ContentPackManifestSchema
>;

export interface ContentPack<TData = unknown> {
  manifest: ContentPackManifest;
  data: TData;
}

export interface ContentPackDescriptor {
  id: string;
  version: string;
}

export type ContentPackIssueCode =
  | "invalid_json"
  | "manifest_invalid"
  | "unsupported_schema_version"
  | "domain_mismatch"
  | "unknown_domain"
  | "payload_invalid"
  | "domain_invalid"
  | "dependency_invalid"
  | "dependency_duplicate"
  | "dependency_self"
  | "dependency_missing"
  | "dependency_incompatible"
  | "dependency_cycle"
  | "pack_duplicate"
  | "pack_not_found"
  | "pack_dependents"
  | "install_failed";

export interface ContentPackValidationIssue {
  code: ContentPackIssueCode;
  message: string;
  path?: string;
  packId?: string;
  dependencyId?: string;
}

export type ContentPackValidationResult<TData = unknown> =
  | {
      ok: true;
      pack: ContentPack<TData>;
      issues: [];
    }
  | {
      ok: false;
      pack?: undefined;
      issues: ContentPackValidationIssue[];
    };

export class ContentPackValidationError extends Error {
  readonly issues: readonly ContentPackValidationIssue[];

  constructor(
    issues: readonly ContentPackValidationIssue[],
    message = issues[0]?.message ?? "Invalid content pack"
  ) {
    super(message);
    this.name = "ContentPackValidationError";
    this.issues = issues;
  }
}

export interface ContentPackInstallContext {
  readonly manifest: ContentPackManifest;
  /** Unique ownership id for this pack installation across all touched registries. */
  readonly scopeId: string;
  /**
   * Returns the pack's scoped view of a registry. All scopes created through
   * the context roll back together if installation fails.
   */
  scope<T>(registry: Registry<T>): RegistryScope<T>;
}

export interface ContentPackDomain<TData = unknown> {
  readonly id: string;
  /** Domain-owned validation schema for declarative pack data. */
  readonly dataSchema: z.ZodType<TData>;
  /**
   * Optional semantic checks run before any registry write. Domain validators
   * inspect entries, references and conflicts and return issues without
   * touching shared state.
   */
  readonly validate?: (
    data: TData,
    context: { manifest: ContentPackManifest }
  ) => readonly ContentPackValidationIssue[] | void;
  /**
   * Registers validated entries into scoped registries. Use
   * `context.scope(registry).register(entry)` so a failed install leaves no
   * partial entries behind.
   */
  readonly install: (
    data: TData,
    context: ContentPackInstallContext
  ) => void;
}
