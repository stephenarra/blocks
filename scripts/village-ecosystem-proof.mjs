import fs from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright";

const { values } = parseArgs({
  options: {
    url: { type: "string", default: "http://localhost:3000" },
    layout: { type: "string", default: "cliffside-harbor" },
    seed: { type: "string", default: "42" },
    seconds: { type: "string", default: "90" },
    out: { type: "string", default: ".village-proof/ecosystem" },
    project: { type: "string" },
    landscape: { type: "boolean", default: false },
    channel: { type: "string" },
    gpu: { type: "boolean", default: false },
    video: { type: "boolean", default: false },
  },
});
const target = new URL("/village", values.url);
target.search = new URLSearchParams({
  ecosystem: "1",
  ...(values.landscape ? { landscape: "1" } : {}),
  layout: values.layout,
  seed: values.seed,
  hud: "0",
}).toString();
const seconds = Number(values.seconds);
if (!Number.isFinite(seconds) || seconds <= 0) throw new Error("Expected positive --seconds");
const out = path.resolve(values.out);
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({
  channel: values.channel,
  args: values.gpu
    ? ["--use-angle=metal", "--enable-gpu"]
    : ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});

try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    ...(values.video ? { recordVideo: { dir: out } } : {}),
  });
  try {
    const page = await context.newPage();
    const errors = [];
    const captures = [];
    const events = new Map();
    const projectIds = new Set();
    const seen = new Set();
    let trackedProject = values.project;
    let initialResidentIds;
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(target.toString(), { waitUntil: "domcontentloaded" });
    try {
      await page.waitForFunction(() => typeof window.__villageInspect === "function", null, {
        polling: 250,
        timeout: 120_000,
      });
    } catch {
      const body = await page.locator("body").innerText();
      throw new Error(`Village inspection did not become ready: ${errors.join(" | ") || body.slice(0, 500)}`);
    }
    const deadline = Date.now() + Math.max(90_000, seconds * 4_000);
    let sample;

    async function capture(name, event) {
      if (seen.has(name)) return;
      seen.add(name);
      const visibility = event?.actorId
        ? await page.evaluate((actorId) => {
            const view = window.__villageInspect({ visibility: true });
            return view.visibility.subjects.find(
              (subject) => subject.identity?.simAgentId === actorId
            ) ?? null;
          }, event.actorId)
        : null;
      const image = `${name}.png`;
      await page.screenshot({ path: path.join(out, image), timeout: 120_000 });
      captures.push({
        name,
        time: sample.time,
        event,
        actorVisibility: visibility,
        wetChannelIds: sample.wetChannelIds,
        trailSegments: sample.trailSegments,
        image,
      });
    }

    do {
      sample = await page.evaluate(() => {
        const view = window.__villageInspect();
        return {
          time: view.simTime,
          speed: view.simSpeed,
          hudHidden: view.hudHidden,
          core: view.core,
          place: view.place,
          wetChannelIds: (view.channels ?? []).filter(({ wet }) => wet).map(({ placementId }) => placementId),
          trailSegments: view.landHistory?.trails?.length ?? 0,
          renderedResidents: view.renderedResidents.map(({ id }) => id),
        };
      });
      if (!sample.hudHidden || sample.speed !== 1) {
        throw new Error("Ecosystem proof requires HUD-hidden 1× playback");
      }
      initialResidentIds ??= sample.core.residents.map(({ id }) => id);
      await capture("ordinary-village", null);
      for (const project of sample.core.projects) {
        if (project.completion.kind === "place_change") projectIds.add(project.siteId);
      }
      for (const event of sample.core.events) {
        if (events.has(event.id)) continue;
        events.set(event.id, event);
        if (event.kind === "population_admitted" &&
            sample.renderedResidents.includes(event.actorId)) {
          await capture("newcomer-on-the-way", event);
        }
        if (values.landscape && event.kind === "water_collected" &&
            sample.renderedResidents.includes(event.actorId)) {
          await capture("fetching-water", event);
        }
        if (projectIds.has(event.siteId) && event.kind === "project_proposed") {
          trackedProject ??= event.siteId;
        }
        if (event.siteId === trackedProject) {
          if (event.kind === "project_proposed") await capture("proposed", event);
          if (event.kind === "work_started") await capture("working", event);
          if (event.kind === "project_completed" &&
              sample.place.appliedCompletionIds.includes(`completion:${event.id}`)) {
            await capture("placed", event);
          }
        }
      }
      if (sample.time >= seconds) break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    } while (Date.now() < deadline);

    const report = {
      url: target.toString(),
      recordedThrough: sample.time,
      captures,
      trackedProject,
      errors,
      initialResidentIds,
      finalResidentIds: sample.core.residents.map(({ id }) => id),
      renderedResidents: sample.renderedResidents,
      events: [...events.values()].filter((event) =>
        projectIds.has(event.siteId) || event.kind.startsWith("population_") ||
        event.kind === "water_collected" || event.kind === "garden_watered"
      ),
      appliedCompletionIds: sample.place.appliedCompletionIds,
    };
    const reportFile = path.join(out, "report.json");
    await fs.writeFile(reportFile, JSON.stringify(report, null, 2));
    console.log(`${reportFile} (${sample.time}s 1×, ${captures.length} captures)`);
    const placedCapture = captures.find((capture) => capture.name === "placed");
    const channelId = trackedProject?.startsWith("project:channel:")
      ? trackedProject.slice("project:".length)
      : null;
    if (errors.length || sample.time < seconds ||
        (channelId && !placedCapture?.wetChannelIds.includes(channelId)) ||
        !["proposed", "working", "placed"].every((phase) => seen.has(phase))) {
      process.exitCode = 1;
    }
  } finally {
    await context.close();
  }
} finally {
  await browser.close();
}
