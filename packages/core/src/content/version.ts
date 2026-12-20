export interface SemVer {
  major: number;
  minor: number;
  patch: number;
  prerelease: readonly (string | number)[];
  build?: string;
}

const SEMVER_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

const parsePrerelease = (raw?: string): readonly (string | number)[] => {
  if (!raw) return [];
  return raw.split(".").map((part) => (/^\d+$/.test(part) ? Number(part) : part));
};

export const parseSemVer = (value: string): SemVer | null => {
  if (typeof value !== "string") return null;
  const match = SEMVER_PATTERN.exec(value.trim());
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: parsePrerelease(match[4]),
    ...(match[5] ? { build: match[5] } : {}),
  };
};

export const isValidSemVer = (value: string): boolean =>
  parseSemVer(value) !== null;

const compareIdentifier = (a: string | number, b: string | number): number => {
  if (typeof a === "number" && typeof b === "number") {
    return a === b ? 0 : a < b ? -1 : 1;
  }
  if (typeof a === "number") return -1;
  if (typeof b === "number") return 1;
  return a === b ? 0 : a < b ? -1 : 1;
};

export const compareSemVer = (a: SemVer, b: SemVer): number => {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;

  const aPre = a.prerelease;
  const bPre = b.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;

  const length = Math.max(aPre.length, bPre.length);
  for (let index = 0; index < length; index += 1) {
    const left = aPre[index];
    const right = bPre[index];
    if (left === undefined) return -1;
    if (right === undefined) return 1;
    const difference = compareIdentifier(left, right);
    if (difference !== 0) return difference;
  }
  return 0;
};

const compareWithOperator = (
  version: SemVer,
  operator: string,
  target: SemVer
): boolean => {
  const difference = compareSemVer(version, target);
  switch (operator) {
    case ">":
      return difference > 0;
    case ">=":
      return difference >= 0;
    case "<":
      return difference < 0;
    case "<=":
      return difference <= 0;
    case "=":
      return difference === 0;
    default:
      return false;
  }
};

interface Comparator {
  operator: ">" | ">=" | "<" | "<=" | "=";
  version: SemVer;
}

const expandComparator = (token: string): Comparator[] | null => {
  if (token === "*" || token.toLowerCase() === "x") return [];

  const match = /^(>=|<=|>|<|=|\^|~)?(.+)$/.exec(token);
  if (!match) return null;
  const operator = match[1] ?? "=";
  const version = parseSemVer(match[2]!);
  if (!version) return null;

  const upper = (major: number, minor: number, patch: number): Comparator => ({
    operator: "<",
    version: { major, minor, patch, prerelease: [] },
  });

  switch (operator) {
    case "^": {
      if (version.major > 0) {
        return [
          { operator: ">=", version },
          upper(version.major + 1, 0, 0),
        ];
      }
      if (version.minor > 0) {
        return [
          { operator: ">=", version },
          upper(0, version.minor + 1, 0),
        ];
      }
      return [
        { operator: ">=", version },
        upper(0, 0, version.patch + 1),
      ];
    }
    case "~":
      return [
        { operator: ">=", version },
        upper(version.major, version.minor + 1, 0),
      ];
    case ">":
    case ">=":
    case "<":
    case "<=":
    case "=":
      return [{ operator, version }];
    default:
      return null;
  }
};

const parseRangeBranch = (branch: string): Comparator[] | null => {
  const normalized = branch
    .trim()
    .replace(/(>=|<=|>|<|=|\^|~)\s+/g, "$1");
  if (!normalized) return null;
  const tokens = normalized.split(/\s+/);
  const comparators: Comparator[] = [];
  for (const token of tokens) {
    const expanded = expandComparator(token);
    if (expanded === null) return null;
    comparators.push(...expanded);
  }
  return comparators;
};

export const isValidVersionRange = (range: string): boolean => {
  if (typeof range !== "string" || range.trim().length === 0) return false;
  return range
    .split("||")
    .every((branch) => parseRangeBranch(branch) !== null);
};

/**
 * A small semver range matcher for pack dependency constraints: exact versions,
 * `*`, `^`, `~`, comparison operators, AND separated by spaces and OR by `||`.
 */
export const satisfiesVersionRange = (
  version: string,
  range: string
): boolean => {
  const parsed = parseSemVer(version);
  if (!parsed || !isValidVersionRange(range)) return false;
  if (parsed.prerelease.length > 0 && !range.includes("-")) return false;
  return range
    .split("||")
    .some((branch) => {
      const comparators = parseRangeBranch(branch);
      if (!comparators) return false;
      return comparators.every((comparator) =>
        compareWithOperator(parsed, comparator.operator, comparator.version)
      );
    });
};
