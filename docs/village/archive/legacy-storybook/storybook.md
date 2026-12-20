# A living storybook

Start with [A place at the table](design.md) for type, palette, staging, the opening minute and production review.
See [What brings someone back?](returning.md) for the opening minute, scene boundaries and progression experiments.
Play on [/village](http://localhost:3000/village) is a watercolor the player is reading and painting into. One person is in the light. A placement is a stroke made for them. When the evening writes a real fact, the page turns and the next person is the picture. The player guides the book by where the stroke goes.

This file is the feel of that page. [replay-and-maps.md](replay-and-maps.md) is still the day. [glade.md](glade.md) is still what a placement does to the walks. [characters.md](characters.md) is still who is drawn and how their gesture changes. [illustration.md](illustration.md) is still how a mesh is made. The book cover in the scene is the menu. This document is the play that follows it.

A change that cannot point at one of the four frames below is out of scope. Writing a wish here does not permit a new route, resident, day, or camera.

## The test

Cover the words. At phone size, a stranger should be able to say:

1. Who is this page about?
2. What are they waiting for?
3. What did my last stroke change in them, and what did it make harder?

If the answer needs a caption, the page is unfinished. Coin chimes may acknowledge a coin that has arrived. They do not carry the sentence.

## Four layers, one picture

Each layer already has an owner in the scene. Strengthen that owner. A second story model, a second camera, or a panel that explains the picture fails the test above.

| Layer | What the player should feel | Where it already lives |
| --- | --- | --- |
| **Reading** | One illustration. One person, one gesture, quiet paper around them. A real evening fact turns the page and frames whoever that fact left waiting. A waiting fact holds the same page. A tap returns to the island they can shape, and the first tap does not place a card. | `storyPlate.ts`, the `story` camera in `VillageCamera.tsx`, `quietCrowd` while the plate is open |
| **Caring** | The stroke is for someone. Bread and the willow pool are two ways to meet the rabbit. The evening writes who is still without a door. Their body shows the fact: the cloth, the ear, the pot, the creel. | `cast.ts`, `day.ts`, [characters.md](characters.md) |
| **Painting** | A placement arrives as pigment on the page, then settles into the solid the walk needs. Paths, beds, and water marks read as strokes. Once the stroke has settled, orbit still reads a volume. Undo lifts the wash. | `PaintedVillage`, `StorybookPostStack`, the meadow and brook washes |
| **Guiding** | Where the stroke goes chooses the next page. A cottage on the hall's bank and a cottage across the brook are two different mornings. The book offers no dialogue tree. | [replay-and-maps.md](replay-and-maps.md), [glade.md](glade.md) |

## What already runs

- Local Play opens a story plate on the morning thought and plays a paper turn with `villageAudio.turnPage()`.
- The plate frames the rabbit at the hall, quiets other villagers, and narrows the view. Tap to help restores the game camera.
- A non-waiting evening fact can turn the page. `still-hungry` and the other waiting facts do not.
- The cast already remembers who was fed, who helped, and who still needs a door.

## Two pictures

These are separate jobs. A change names which one it serves.

**The page** is the close shot of one character. That view should look like the watercolor. On the opening page the rabbit is big enough that, with the words covered, his ear and the red cloth read. No other villager shares the plate. Tap to help leaves the page and returns to the island.

**The village** is a warm, walkable landscape painted on that same paper. Buildings, banks and people retain their depth as you orbit. Let outer grass and water run dry into the page. Retire the floating rock base. See [where the painting ends](design.md#where-the-painting-ends).

**When you place something**, it appears as a wash of paint, then settles into a solid building or a stroke of path. It does not pop up like a toy. Undo lifts the wash. Once it has settled, orbit still reads a volume.

The hedgehog and the otter, and the way the rabbit's gesture changes after bread or the pool, stay in [characters.md](characters.md). They wait until the opening page holds at phone size. Seasons, further households, and another island stay in the later phases of [replay-and-maps.md](replay-and-maps.md).

## A change may not

- Add a panel that explains a page the picture does not show.
- Turn a page on a waiting fact.
- Leave the crowd inside an open story plate.
- Bring a placement in by scaling a model up from a point.
- Add a camera beyond the story plate and the cameras Play already has, while the opening page still fails.
- Repaint the whole island so every orbit angle matches the key art. The page is the illustration. The island stays a warm painted place.
