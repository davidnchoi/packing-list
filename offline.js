// Keeps a copy of the page, so it opens with no signal. The server is always asked first,
// so the newest page shows whenever there is one. Rules: how-the-parts-fit.md, section 6.
"use strict";

const COPIES = "packing-list-offline-";
const COPY = COPIES + "1"; // goes up only when FILES or the way of saving changes
const PAGE = "./";
const FILES = [PAGE, "manifest.webmanifest", "icon.png"];
const PATIENCE = 4000; // milliseconds to wait for the server before showing the copy

const pathOf = (file) => new URL(file, self.location).pathname;
const fileAt = new Map(FILES.map((file) => [pathOf(file), file]));
fileAt.set(pathOf("index.html"), PAGE);

// A Wi-Fi sign-in page can arrive as a normal answer, so the page's own title is checked too.
async function isGood(file, response) {
  if (!response.ok || response.redirected || response.type !== "basic") return false;
  const text = await response.clone().text(); // read to the end: a cut-off answer is an error
  return file !== PAGE || text.includes("<title>Packing list</title>");
}

async function save(file, response) {
  const copy = await caches.open(COPY);
  await copy.put(file, response);
}

async function saved(file) {
  try {
    const copy = await caches.open(COPY);
    return await copy.match(file);
  } catch {
    return undefined;
  }
}

async function install() {
  const answers = await Promise.all(FILES.map(async (file) => {
    const response = await fetch(file, { cache: "reload" });
    if (!(await isGood(file, response))) throw new Error("Not a good answer: " + file);
    return response;
  }));
  await Promise.all(FILES.map((file, i) => save(file, answers[i])));
  await self.skipWaiting();
}

async function activate() {
  const old = (await caches.keys()).filter((name) => name.startsWith(COPIES) && name !== COPY);
  await Promise.all(old.map((name) => caches.delete(name)));
  await self.clients.claim();
}

function answer(event, file) {
  const asked = fetch(event.request, { cache: "no-cache" });
  const good = asked.then(async (response) => ((await isGood(file, response)) ? response : null)).catch(() => null);

  // Also when the answer comes after the copy was shown. A full phone must not stop the page from opening.
  const kept = good.then((response) => response && save(file, response.clone())).catch(() => {});
  event.waitUntil(kept);

  const tooLong = new Promise((done) => setTimeout(done, PATIENCE, null));
  return Promise.race([good, tooLong]).then(async (response) => response || (await saved(file)) || (await good) || asked);
}

self.addEventListener("install", (event) => event.waitUntil(install()));
self.addEventListener("activate", (event) => event.waitUntil(activate()));
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  const file = url.origin === self.location.origin && fileAt.get(url.pathname);
  if (event.request.method === "GET" && file) event.respondWith(answer(event, file));
});
