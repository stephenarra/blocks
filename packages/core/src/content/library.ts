import type { Registry } from "../registry";
import {
  ContentPackValidationError,
  type ContentPack,
  type ContentPackDescriptor,
  type ContentPackDomain,
  type ContentPackInstallContext,
  type ContentPackValidationIssue,
  type ContentPackValidationResult,
} from "./schema";
import {
  validateContentPack,
  validateContentPackDependencyGraph,
} from "./validation";

export interface InstalledContentPack<TData = unknown>
  extends ContentPack<TData> {
  /** Unique ownership scope id for this installation. */
  readonly scopeId: string;
}

interface InstalledRecord extends InstalledContentPack {
  readonly touchedRegistries: readonly Registry<unknown>[];
}

export interface ContentPackLibraryOptions {
  readonly domains: readonly ContentPackDomain<any>[];
  /** Pack descriptors available outside this library (for example built-in data). */
  readonly externalPacks?: readonly ContentPackDescriptor[];
}

export interface ContentPackInstallOptions {
  /** Restrict validation to a specific registered domain id. */
  readonly domain?: string;
  /** Replace an already installed pack with the same id. */
  readonly replace?: boolean;
}

type AnyContentPackDomain = ContentPackDomain<any>;

/**
 * Holds installed content packs, validates manifests and dependencies, and
 * installs domain entries atomically into scoped registries. A failed install
 * rolls back every scope it touched; uninstall clears the pack's scopes and
 * respects required dependents.
 */
export class ContentPackLibrary {
  private readonly domains = new Map<string, AnyContentPackDomain>();
  private readonly installed = new Map<string, InstalledRecord>();
  private readonly externalPacks: ContentPackDescriptor[];
  private scopeSequence = 0;

  constructor(options: ContentPackLibraryOptions) {
    for (const domain of options.domains) {
      this.registerDomain(domain);
    }
    this.externalPacks = [...(options.externalPacks ?? [])];
  }

  registerDomain(domain: AnyContentPackDomain): void {
    if (!domain.id || this.domains.has(domain.id)) {
      throw new Error(`Content pack domain "${domain.id}" is already registered`);
    }
    this.domains.set(domain.id, domain);
  }

  private availableDescriptors(): ContentPackDescriptor[] {
    return [
      ...this.externalPacks,
      ...[...this.installed.values()].map((record) => ({
        id: record.manifest.id,
        version: record.manifest.version,
      })),
    ];
  }

  validate(
    raw: unknown,
    options: ContentPackInstallOptions = {}
  ): ContentPackValidationResult {
    const rawRecord =
      raw && typeof raw === "object"
        ? (raw as Record<string, unknown>)
        : undefined;
    const rawManifest =
      rawRecord && rawRecord.manifest && typeof rawRecord.manifest === "object"
        ? (rawRecord.manifest as Record<string, unknown>)
        : undefined;
    const manifestDomain =
      typeof rawManifest?.domain === "string" ? rawManifest.domain : undefined;
    const domainId = options.domain ?? manifestDomain;
    if (!domainId) {
      return {
        ok: false,
        issues: [
          {
            code: "manifest_invalid",
            message: "Content pack manifest is missing a domain",
            path: "manifest.domain",
          },
        ],
      };
    }
    const domain = this.domains.get(domainId);
    if (!domain) {
      return {
        ok: false,
        issues: [
          {
            code: "unknown_domain",
            message: `No content pack domain registered for "${domainId}"`,
            path: "manifest.domain",
            ...(typeof rawManifest?.id === "string"
              ? { packId: rawManifest.id }
              : {}),
          },
        ],
      };
    }

    const result = validateContentPack(raw, {
      domain,
      available: this.availableDescriptors(),
    });
    if (!result.ok) return result;

    const { manifest } = result.pack;
    if (options.domain && manifest.domain !== options.domain) {
      return {
        ok: false,
        issues: [
          {
            code: "domain_mismatch",
            message: `Pack "${manifest.id}" targets domain "${manifest.domain}", not "${options.domain}"`,
            path: "manifest.domain",
            packId: manifest.id,
          },
        ],
      };
    }
    if (this.installed.has(manifest.id) && !options.replace) {
      return {
        ok: false,
        issues: [
          {
            code: "pack_duplicate",
            message: `Content pack "${manifest.id}" is already installed`,
            path: "manifest.id",
            packId: manifest.id,
          },
        ],
      };
    }
    return result;
  }

  install<TData = unknown>(
    raw: unknown,
    options: ContentPackInstallOptions = {}
  ): InstalledContentPack<TData> {
    const result = this.validate(raw, options);
    if (!result.ok) throw new ContentPackValidationError(result.issues);
    const pack = result.pack as ContentPack<TData>;
    const domain = this.domains.get(pack.manifest.domain);
    if (!domain) {
      throw new ContentPackValidationError([
        {
          code: "unknown_domain",
          message: `No content pack domain registered for "${pack.manifest.domain}"`,
          packId: pack.manifest.id,
        },
      ]);
    }

    this.scopeSequence += 1;
    const scopeId = `pack:${pack.manifest.domain}:${pack.manifest.id}@${pack.manifest.version}#${this.scopeSequence}`;
    const touchedRegistries: Registry<unknown>[] = [];

    const context: ContentPackInstallContext = {
      manifest: pack.manifest,
      scopeId,
      scope: <T>(registry: Registry<T>) => {
        const erased = registry as unknown as Registry<unknown>;
        if (!touchedRegistries.includes(erased)) {
          touchedRegistries.push(erased);
        }
        return registry.scope(scopeId);
      },
    };

    try {
      domain.install(pack.data, context);
    } catch (error) {
      for (const registry of touchedRegistries) {
        registry.scope(scopeId).clear();
      }
      throw new ContentPackValidationError([
        {
          code: "install_failed",
          message: error instanceof Error ? error.message : String(error),
          packId: pack.manifest.id,
        },
      ]);
    }

    const previous = this.installed.get(pack.manifest.id);
    if (previous) {
      for (const registry of previous.touchedRegistries) {
        registry.scope(previous.scopeId).clear();
      }
    }

    const record: InstalledRecord = {
      manifest: pack.manifest,
      data: pack.data,
      scopeId,
      touchedRegistries,
    };
    this.installed.set(pack.manifest.id, record);
    return {
      manifest: record.manifest,
      data: record.data as TData,
      scopeId: record.scopeId,
    };
  }

  parseJson<TData = unknown>(
    json: string,
    options: ContentPackInstallOptions = {}
  ): InstalledContentPack<TData> {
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
    return this.install(parsed, options);
  }

  validateDependencyGraph(
    packs: readonly Pick<ContentPack, "manifest">[]
  ): ContentPackValidationIssue[] {
    return validateContentPackDependencyGraph(packs, this.availableDescriptors());
  }

  uninstall(packId: string, options: { force?: boolean } = {}): boolean {
    const record = this.installed.get(packId);
    if (!record) {
      throw new ContentPackValidationError([
        {
          code: "pack_not_found",
          message: `Content pack "${packId}" is not installed`,
          packId,
        },
      ]);
    }
    if (!options.force) {
      const dependents = [...this.installed.values()].filter(
        (candidate) =>
          candidate.manifest.id !== packId &&
          (candidate.manifest.dependencies ?? []).some(
            (dependency) =>
              dependency.id === packId && !dependency.optional
          )
      );
      if (dependents.length > 0) {
        throw new ContentPackValidationError(
          dependents.map((dependent) => ({
            code: "pack_dependents" as const,
            message: `Pack "${dependent.manifest.id}" depends on "${packId}"`,
            packId: dependent.manifest.id,
            dependencyId: packId,
          }))
        );
      }
    }
    for (const registry of record.touchedRegistries) {
      registry.scope(record.scopeId).clear();
    }
    this.installed.delete(packId);
    return true;
  }

  get<TData = unknown>(
    packId: string
  ): InstalledContentPack<TData> | undefined {
    const record = this.installed.get(packId);
    if (!record) return undefined;
    return {
      manifest: record.manifest,
      data: record.data as TData,
      scopeId: record.scopeId,
    };
  }

  has(packId: string): boolean {
    return this.installed.has(packId);
  }

  list(): InstalledContentPack[] {
    return [...this.installed.values()].map((record) => ({
      manifest: record.manifest,
      data: record.data,
      scopeId: record.scopeId,
    }));
  }

  descriptors(): ContentPackDescriptor[] {
    return this.availableDescriptors();
  }
}

export const createContentPackLibrary = (
  options: ContentPackLibraryOptions
): ContentPackLibrary => new ContentPackLibrary(options);
