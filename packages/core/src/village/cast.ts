import { z } from "zod";

/**
 * The people local Play can care about. Gifts and limits are who they are.
 * Home, food, help, and discoveries are the history the days write.
 * Shared rooms do not use this state.
 */
export const PERSON_IDS = ["rabbit", "otter", "hedgehog"] as const;
export type PersonId = (typeof PERSON_IDS)[number];

export const PERSON_GIFTS = ["hearth", "fishing", "garden"] as const;
export type PersonGift = (typeof PERSON_GIFTS)[number];

export const PERSON_LIMITS = ["avoids-water", "stays-by-water", "needs-door"] as const;
export type PersonLimit = (typeof PERSON_LIMITS)[number];

export const PERSON_HOMES = ["hall", "green", "far-bank", "roadside"] as const;
export type PersonHome = (typeof PERSON_HOMES)[number];

export const FOODS = ["bread", "fish"] as const;
export type Food = (typeof FOODS)[number];

export const DAY_PHASES = ["morning", "day", "evening"] as const;
export type DayPhase = (typeof DAY_PHASES)[number];

export const PersonRecordSchema = z.object({
  id: z.enum(PERSON_IDS),
  gift: z.enum(PERSON_GIFTS),
  limit: z.enum(PERSON_LIMITS),
  present: z.boolean(),
  home: z.enum(PERSON_HOMES),
  door: z.boolean(),
  /** The doorway accepted on the page turn. Older saves only recorded the bank. */
  cottageId: z.string().optional(),
  fedBy: z.enum(FOODS).nullable(),
  helpedBy: z.enum(PERSON_IDS).nullable(),
  knows: z.array(z.string()),
  settled: z.boolean(),
});
export type PersonRecord = z.infer<typeof PersonRecordSchema>;

export const CastStateSchema = z.object({
  day: z.number().int().positive(),
  phase: z.enum(DAY_PHASES),
  focusId: z.enum(PERSON_IDS),
  people: z.array(PersonRecordSchema).length(3),
  revealed: z.array(z.string()),
  lastFact: z.string().nullable(),
});
export type CastState = z.infer<typeof CastStateSchema>;

const rabbit = (): PersonRecord => ({
  id: "rabbit",
  gift: "hearth",
  limit: "avoids-water",
  present: true,
  home: "hall",
  door: true,
  fedBy: null,
  helpedBy: null,
  knows: [],
  settled: false,
});

const otter = (): PersonRecord => ({
  id: "otter",
  gift: "fishing",
  limit: "stays-by-water",
  present: false,
  home: "far-bank",
  door: false,
  fedBy: null,
  helpedBy: null,
  knows: [],
  settled: false,
});

const hedgehog = (): PersonRecord => ({
  id: "hedgehog",
  gift: "garden",
  limit: "needs-door",
  present: false,
  home: "roadside",
  door: false,
  fedBy: null,
  helpedBy: null,
  knows: [],
  settled: false,
});

export const createOpeningCast = (): CastState => ({
  day: 1,
  phase: "morning",
  focusId: "rabbit",
  people: [rabbit(), otter(), hedgehog()],
  revealed: [],
  lastFact: null,
});

export const personById = (cast: CastState, id: PersonId): PersonRecord => {
  const found = cast.people.find((person) => person.id === id);
  if (!found) throw new Error(`Missing ${id}`);
  return found;
};

/** Only an explicit bread or fish feed counts; a missing fedBy is still hungry. */
export const isFedBy = (fedBy: unknown): fedBy is Food =>
  fedBy === "bread" || fedBy === "fish";

export const isPersonFed = (
  person: Pick<PersonRecord, "fedBy"> | null | undefined
): boolean => isFedBy(person?.fedBy);

export const personFedBy = (
  cast: CastState | null | undefined,
  id: PersonId
): Food | null => {
  const person = cast?.people?.find((entry) => entry.id === id);
  return isFedBy(person?.fedBy) ? person.fedBy : null;
};

export const rabbitFedBy = (cast: CastState | null | undefined): Food | null =>
  personFedBy(cast, "rabbit");

export type CastRabbitMood = "hungry" | "fed";

export const rabbitMood = (
  cast: CastState | null | undefined
): CastRabbitMood => (rabbitFedBy(cast) ? "fed" : "hungry");

export const cloneCast = (cast: CastState): CastState => ({
  day: cast.day,
  phase: cast.phase,
  focusId: cast.focusId,
  revealed: cast.revealed.slice(),
  lastFact: cast.lastFact,
  people: cast.people.map((person) => ({ ...person, knows: person.knows.slice() })),
});

export const mapPerson = (
  cast: CastState,
  id: PersonId,
  change: (person: PersonRecord) => PersonRecord
): CastState => ({
  ...cast,
  people: cast.people.map((person) => (person.id === id ? change({ ...person, knows: person.knows.slice() }) : person)),
});
