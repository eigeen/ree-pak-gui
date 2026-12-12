import { open, test } from "nsh/test";

// A missing key exercises the real GPU mount, first frame and event bridge without game assets.
test("model preview mounts and reports a missing model on Windows", async () => {
  const app = await open("./ModelSurface.tsx");
  await app.waitUntil(() => app.texts().includes("mounted"));
  // The headless host lays out views but has no GPU.
  if (app.texts().includes("windows")) {
    await app.waitUntil(() => app.texts().includes("1: Model released"), { timeout: 15000 });
  }
});
