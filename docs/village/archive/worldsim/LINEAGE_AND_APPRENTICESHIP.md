# Lineage, apprenticeship and inherited knowledge

Design idea · December 2026

Status: idea only. This note records a possible next layer after [divergent settlement evolution](DIVERGENT_SETTLEMENTS.md). It does not change live rules.

A spectator should be able to say “The old fisher left, and for a while the west bank fished badly. Two younger residents kept going to the racks with her apprentice. When the dock came back, those three were the ones who knew how to use it.”

## Why this idea exists

Harbor already lets a bank learn a livelihood. Each bank keeps one current trade, a maturity value, and retained experience for farming, fishing and forestry. Production is credited from resident count, trade viability and that shared maturity. Visual specialists are a stable prefix of the roster: maturity decides how many residents look like they practice the bank trade, and every active worker shares the same maturity.

That shared memory is why a repaired dock can restore fishing quickly, and why every healthy settlement of the same kind tends toward the same ceiling. The bank remembers. Individual residents do not.

Individual apprenticeship, household history and knowledge passed between generations would make a settlement’s character depend on who stayed, who left, who taught whom, and what a household lived through.

## Player promise

The player still edits the island. Residents still choose how to use it. The new question is whether a place can keep a skill after the people who first learned it are gone.

Useful stories this should make possible:

- A grove appears, and one resident starts cutting timber. Neighbors who work beside them pick up the trade over several visits.
- A skilled fisher emigrates during a shortage. The remaining residents keep fishing, with slower catches, until someone else becomes practiced.
- A household that survived a lost crossing keeps using the farm stand even after the bridge returns.
- A newcomer arrives unskilled, follows a practiced resident, and later becomes the person others follow.
- Two banks on identical terrain diverge because one kept its teachers and the other lost them.

## What the live simulation already has

These facts bound the idea. Any later implementation should reuse them.

| Current fact | Where it lives | Consequence for this idea |
| --- | --- | --- |
| Bank trade, maturity and experience are shared | [`settlementEvolution.ts`](../../packages/core/src/village/settlementEvolution.ts) | A switch, recovery or production change currently happens for the whole bank at once. |
| Production is `residents × viability × maturity` | `stepSettlementEvolution` | Individual skill does not yet change food or materials. |
| Departures remove the most recently appended resident and protect four founders | `stepSettlementDeparture` | The people who leave are the newest arrivals. Founders stay even if they never practiced the current trade. |
| Newcomers spawn from a fresh cohort with empty beliefs, rumors and inventions | `createAgent` in [`worldSim.ts`](../../packages/core/src/village/worldSim.ts) | Arrivals currently bring no household memory and no trade skill. |
| Agents already hold personal knowledge | beliefs, rumors, inventions, trust, temperament, ambition | Livelihood skill can follow the same personal, bounded, inspectable pattern. |
| Inventions already spread by gossip and notice boards | `shareInventions` | Teaching a trade can reuse proximity, trust and visibility rules. |
| Visual specialists follow bank maturity | [`residentSpecialty.ts`](../../apps/web/src/village-engine/residentSpecialty.ts) | The scene currently shows a bank’s skill, then assigns anonymous workers to illustrate it. |
| Local saves store island edits only | [`CONTRACT.md`](CONTRACT.md), [`storage.ts`](../../apps/web/src/village-engine/storage.ts) | Learned trades already last for the current session. Lineage would make that session memory more personal, and would later raise a persistence question. |
| Harbor population is capped at 12 per bank | `WORLD_SIM_MAX_AGENTS_PER_FACTION` | Per-resident skill stays cheap. The interesting limit is who is present. |

The garden fallback already keeps a learned stall after the bridge returns. That is settlement memory at the work-site level. Lineage would add the same kind of memory to people and households.

## Proposed model

Keep three layers, each with a different lifetime.

### 1. Personal skill

Each Harbor resident carries a small skill record:

- `practice`: farming, fishing, forestry, each 0–1
- `role`: `novice | apprentice | practitioner | teacher`
- `mentorId`: the resident they currently learn from, if any
- `householdId`: the cottage or founding household they belong to
- `taughtBy`: a short bounded list of teachers, newest first

Skill rises while the resident actually works a reachable site. Skill falls slowly while the resident is idle, hungry or practicing a different trade. A teacher’s own output dips while an apprentice is paired with them.

Bank trade, maturity and experience become **derived summaries**. The west bank is a fishing bank when enough residents practice fishing well enough to keep the racks busy. Retained bank experience can remain as a floor so a brief absence does not erase a livelihood, while the ceiling comes from living practitioners.

### 2. Apprenticeship

A novice notices a practitioner of a viable local trade and starts accompanying them. Teaching requires:

- a reachable work site
- a mentor with enough practice
- spare attention: the mentor is working, and the pair can occupy nearby stations
- enough trust or same-household familiarity for the lesson to stick

The apprentice copies the mentor’s route and carried goods at first, then works a neighboring station, then works alone. If the mentor leaves, the apprentice keeps the skill they already have and may later teach someone else.

Species affinity still biases who learns quickly. An otter still takes to fishing faster. A rabbit who spent a season beside a practiced fisher can still become useful at the racks. Environment and teaching both matter.

### 3. Households and generations

A household is a cottage plus the residents who sleep there. Founders start as four small households per bank, matching the current founder floor. Later arrivals join a household with a spare bed, or wait until a cottage exists.

Household history is a short bounded memory:

- trades the household has practiced
- shocks it lived through, such as a lost dock, a severed garden route or a winter shortage
- who taught whom inside the household

A generation is a slow clock, on the order of several minutes of healthy settlement time. When a generation turns:

- a practiced resident may become a teacher
- a teacher may retire from daily work and remain as a household elder
- a new resident may be born into a household with a spare bed, carrying a fraction of that household’s practiced skill
- an elder who leaves takes their personal skill with them, while the household keeps a weaker memory of the trade

Births stay inside the existing housing and food caps. Immigration remains the path for growth when households are full. The founder floor still protects a viable settlement.

This is a toybox civilization model. Residents age through roles and household memory. The scene can show younger and older residents through scale, pace and who follows whom.

## How this would change the simulation

### Livelihood choice

Today a bank compares three trade scores and switches after 8–12 seconds of sustained evidence. After this change, residents would switch one at a time.

A lost dock would first idle the fishers. Some would apprentice into farming if gardens were reachable. Others would wait, especially if a teacher remained and the household remembered fishing. The bank summary would change only after enough residents had actually changed work.

That makes mixed banks possible: two fishers and four farmers on the west shore after a partial recovery. The yard layer would need to show the dominant work, plus a smaller second cue when a minority trade is still practiced.

Recovery after a restored dock would depend on remaining skill. If three practiced fishers stayed, fishing would return quickly. If every fisher left and the households remembered only farming, the bank would need a new teaching cycle even with the dock in place.

### Production and growth

Food and materials would come from the residents who actually work, weighted by their practice and by whether a teacher is occupied with an apprentice.

A bank full of novices would grow slowly even on good land. A smaller bank with two teachers and several apprentices could outproduce it. That is the first mechanism that can break the shared 22-resident plateau without raising the cap.

Immigration would dilute average skill unless teaching keeps up. A sudden boom of unskilled arrivals would show as busy paths and thinner stockpiles until apprentices catch up. That gives growth a visible cost.

### Departures

The current rule sends away the newest resident. That protects skill by accident, because newcomers are the least practiced.

A lineage model should choose departures from hardship, crowding and weak household ties. Likely leavers:

- unskilled newcomers with no household bed
- residents whose trade site has been gone for a long time
- households that cannot feed themselves

A teacher leaving should be rare and costly. If a teacher does leave, the scene should show packing, a last visit to the yard, and apprentices continuing with less confidence.

Protecting four founders remains useful as a floor. Those founders should still be able to lose skill if they stop practicing, so the floor preserves people and lets expertise change.

### Knowledge spread

Trade skill should travel more slowly than gossip and more locally than a notice-board blueprint.

| Channel | Speed | What moves | Failure mode |
| --- | --- | --- | --- |
| Working beside a mentor | Slow | Practice in one trade | Mentor busy, site blocked, apprentice hungry |
| Same household | Medium, at rest | Household trade memory and shock memory | Vacant cottage, household split by emigration |
| Gossip | Fast | Rumors, inventions, tile beliefs | Already bounded; keep trade practice out of casual gossip |
| Notice board | Medium | Inventions and posted needs | A posted “we need fishers” can attract apprentices; it should not grant skill |

Cross-bank teaching should be rare and physical. A resident would need to reach the other yard, trust the teacher, and spend time there. That keeps the bridge and the docks meaningful as knowledge routes as well as cargo routes.

### Species and environment

Species affinity stays a learning-rate and preference bias. Environment stays the opportunity. Lineage adds a third term: who is present to teach.

Matched experiments would then have three independent knobs:

1. Same residents, change the land.
2. Same land, swap founding species.
3. Same land and species, remove the teachers or the apprentices.

If only the third knob changes the later village, the lineage layer is doing real work.

### Existing Harbor stories

The garden bridge story can stay intact. Basket delivery remains a physical job. Individual skill would change how quickly a carrier finishes a trip and whether a substitute can take over when the usual badger is busy or gone.

The dock story becomes sharper. Removing the dock already pushes the west bank toward farming. With lineage, restoring the dock would restore fishing only if fishing skill survived in residents or households. A long farming interlude could leave a bank that keeps gardens even after the racks return, until a remaining fisher teaches again.

The farm-stand fallback already remembers a disruption. Household memory could decide which residents reopen the stand first.

### Persistence, reset and inspection

During a session, lineage belongs in core WorldSim state, cloned with agents. Reset and New game clear it.

Local saves currently restore terrain and replay the simulation. Personal skill and household memory would vanish on reload unless saves grow a resident sidecar. That is a later contract change. The first playable version can keep lineage session-scoped, matching today’s learned trades.

Inspection should expose, for each resident, practice, role, mentor and household, and for each bank the derived trade summary. The HUD can stay closed. The Village panel can keep numbers behind the existing details affordance.

### Visual read

The scene has to carry this with the HUD hidden.

| Distance | What should be readable |
| --- | --- |
| Island | Which bank is busy, which yard is quiet, whether a crowd of newcomers is still learning |
| Neighborhood | A teacher and apprentice sharing a station, a household returning to one cottage, a vacant rack after a skilled resident left |
| Character | Who carries the better basket, who follows, who works alone, who packs to leave |

Reuse existing carried goods, work gestures and cottage lanterns. Add pairing and follow behavior before adding new meshes. A younger resident can be slightly smaller and quicker. An elder can walk a shorter daily route and spend more time at the household door.

Avoid nameplates, skill bars and floating icons. If a spectator cannot tell teacher from apprentice by watching, the cue is unfinished.

### Performance and determinism

Harbor tops out at 24 residents. Per-resident skill, one mentor pointer and a small household record are cheap compared with pathing and rendering.

All teaching, births, retirements and departures must be fixed-step and seeded. Pairing should use stable resident ids and reachable sites. The 20 ms live clock and the 0.5 s headless clock must agree on who learned what.

Classic and unobserved Harbor stay on their current rules. Lineage activates only with Harbor evolution.

## Risks

- **Hidden state.** If skill changes production and the scene still shows every worker as equally capable, the village becomes harder to read.
- **Founder lock-in.** If founders never leave and always remain the teachers, later arrivals never change the bank’s character.
- **Skill collapse.** If every departure can remove the last teacher, a short shortage could erase a livelihood the land still supports.
- **Double economies.** Visual trips currently illustrate work and do not pay extra. Individual skill must feed the same production path the bank already uses.
- **Save surprise.** Session-only lineage is consistent with today’s learned trades. Players who reload and expect the same teachers would need a later persistence change, documented before it ships.
- **Scope.** Births, elders, mixed banks and cross-species teaching are all interesting. Shipping them together would hide which rule caused a result.

## Suggested order, if this is built later

1. Give each Harbor resident personal practice in the three trades. Derive bank maturity from living practitioners. Keep current yards and specialist goods.
2. Add apprenticeship: novices follow a reachable teacher, skill transfers slowly, teacher output dips during lessons.
3. Change production and recovery to use living skill, then rerun the existing evolution watch on seeds 1–5 and 42.
4. Add households and cottage occupancy that match the livelihoods layer’s home capacity.
5. Add a slow generation clock, household memory and births inside housing caps.
6. Only then consider save persistence for residents.

Each step needs a paired experiment that changes one cause. A useful first trial: on seed 42, let the west bank mature as fishers, remove the two most practiced fishers, and compare recovery with a control that loses two novices instead.

## Evaluation

Watch with the HUD hidden and ask:

- Who is teaching, and who is learning?
- What happens to the yard when a skilled resident leaves?
- Does a restored dock bring fishing back because the people still know it?
- Can two matched banks diverge because of who remained?
- After several minutes, can a spectator tell a practiced household from a newly arrived one?

If those answers need the inspector, the lineage layer is still only a simulation feature.

## Relation to earlier plans

[Living village](LIVING_VILLAGE.md) made prosperity and the bridge story readable. [Divergent settlements](DIVERGENT_SETTLEMENTS.md) made banks choose farming, fishing or forestry from land, species and shared experience. This note asks the next question: whether that experience lives in the place, or in the people who keep returning to the yard.
