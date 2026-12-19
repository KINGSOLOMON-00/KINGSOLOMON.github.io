/* KidTube Learn: prototype logic
   Storage: localStorage for small settings, IndexedDB for downloaded videos. */

const CATEGORIES = [
  { id: "all",       label: "All",        icon: "🌍", color: "#ffe9a8" },
  { id: "cartoons",  label: "Cartoons",   icon: "🎨", color: "#ffd1dc" },
  { id: "scifi",     label: "Sci-Fi",     icon: "🚀", color: "#d4d9ff" },
  { id: "history",   label: "History",    icon: "🏛️", color: "#ffe0b8" },
  { id: "animals",   label: "Animals",    icon: "🦁", color: "#d3f2c9" },
  { id: "robotics",  label: "Robotics",   icon: "🤖", color: "#cfeaf7" },
  { id: "nature",    label: "Nature",     icon: "🌳", color: "#c9efdc" },
  { id: "volcanoes", label: "Volcanoes",  icon: "🌋", color: "#ffd0c4" },
  { id: "favorites", label: "Favorites",  icon: "❤️", color: "#ffd1dc" },
  { id: "downloads", label: "Downloads",  icon: "⬇️", color: "#e2e2e2" },
];

const $ = (id) => document.getElementById(id);

const state = {
  videos: [],
  category: "all",
  query: "",
  favorites: new Set(JSON.parse(localStorage.getItem("favorites") || "[]")),
  downloaded: new Set(),
  premium: localStorage.getItem("premium") === "1",
  progress: {},          // video id -> 0..100 while downloading
};

/* ---------- IndexedDB (offline video files) ---------- */
let dbPromise;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open("kidtube", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("videos");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}
async function idb(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction("videos", mode);
    const result = fn(tx.objectStore("videos"));
    tx.oncomplete = () => resolve(result && "result" in result ? result.result : undefined);
    tx.onerror = () => reject(tx.error);
  });
}
const saveBlob  = (id, blob) => idb("readwrite", (s) => s.put(blob, id));
const loadBlob  = (id)       => idb("readonly",  (s) => s.get(id));
const removeBlob = (id)      => idb("readwrite", (s) => s.delete(id));
const listIds   = ()         => idb("readonly",  (s) => s.getAllKeys());

/* ---------- Helpers ---------- */
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), 2600);
}
const catInfo = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[0];

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  Object.entries(props).forEach(([k, v]) => {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  });
  children.forEach((c) => node.append(c));
  return node;
}

/* ---------- Parent gate ---------- */
function askParentGate() {
  return new Promise((resolve) => {
    const a = 6 + Math.floor(Math.random() * 7);
    const b = 4 + Math.floor(Math.random() * 6);
    const dlg = $("gateDialog");
    $("gateQuestion").textContent = `To continue, what is ${a} × ${b}?`;
    $("gateAnswer").value = "";
    $("gateError").hidden = true;

    const done = (ok) => {
      $("gateOk").onclick = $("gateCancel").onclick = null;
      dlg.close();
      resolve(ok);
    };
    $("gateOk").onclick = () => {
      if (Number($("gateAnswer").value) === a * b) done(true);
      else $("gateError").hidden = false;
    };
    $("gateCancel").onclick = () => done(false);
    dlg.showModal();
    $("gateAnswer").focus();
  });
}

/* ---------- Rendering ---------- */
function renderCategories() {
  const nav = $("categories");
  nav.replaceChildren();
  CATEGORIES.forEach((c) => {
    nav.append(
      el("button", {
        class: "cat",
        "aria-pressed": String(state.category === c.id),
        onclick: () => { state.category = c.id; renderCategories(); renderGrid(); },
      }, [document.createTextNode(`${c.icon} ${c.label}`)])
    );
  });
}

function visibleVideos() {
  const q = state.query.trim().toLowerCase();
  return state.videos.filter((v) => {
    if (state.category === "favorites" && !state.favorites.has(v.id)) return false;
    if (state.category === "downloads" && !state.downloaded.has(v.id)) return false;
    if (!["all", "favorites", "downloads"].includes(state.category) && v.category !== state.category) return false;
    if (q && !(v.title.toLowerCase().includes(q) || v.description.toLowerCase().includes(q))) return false;
    return true;
  });
}

function renderGrid() {
  const grid = $("grid");
  const list = visibleVideos();
  grid.replaceChildren();
  $("status").textContent = list.length ? "" :
    state.category === "downloads" ? "No downloads yet. Tap Download on a video to watch it without internet." :
    state.category === "favorites" ? "No favorites yet. Tap the heart on a video you like." :
    "No videos found. Try another word or category.";

  list.forEach((v) => grid.append(card(v)));
}

function card(v) {
  const cat = catInfo(v.category);
  const locked = v.premium && !state.premium;
  const isDownloaded = state.downloaded.has(v.id);
  const pct = state.progress[v.id];

  const thumb = el("button", {
    class: "thumb",
    style: `background:${cat.color}`,
    "aria-label": `Play ${v.title}`,
    onclick: () => playVideo(v),
  }, [
    document.createTextNode(cat.icon),
    el("span", { class: v.premium ? "badge" : "badge free", text: v.premium ? "Premium" : "Free" }),
  ]);

  const actions = el("div", { class: "card-actions" }, [
    el("button", { class: "pill", text: locked ? "Unlock" : "Watch", onclick: () => playVideo(v) }),
    el("button", {
      class: "pill ghost heart",
      "aria-pressed": String(state.favorites.has(v.id)),
      "aria-label": "Favorite",
      text: "♥",
      onclick: () => toggleFavorite(v.id),
    }),
    el("button", {
      class: "pill ghost",
      text: isDownloaded ? "Remove" : "Download",
      onclick: () => (isDownloaded ? deleteDownload(v) : startDownload(v)),
    }),
  ]);

  const body = el("div", { class: "card-body" }, [
    el("h3", { text: v.title }),
    el("div", { class: "meta", text: `${cat.label}, ages ${v.age}, ${v.duration}` }),
  ]);
  if (pct !== undefined) {
    const bar = el("div", { class: "progress" }, [el("div", { style: `width:${pct}%` })]);
    body.append(bar);
  }
  body.append(actions);

  return el("article", { class: "card" }, [thumb, body]);
}

/* ---------- Actions ---------- */
function toggleFavorite(id) {
  state.favorites.has(id) ? state.favorites.delete(id) : state.favorites.add(id);
  localStorage.setItem("favorites", JSON.stringify([...state.favorites]));
  renderGrid();
}

async function playVideo(v) {
  if (v.premium && !state.premium) {
    toast("This is a premium video. Ask a parent to unlock it.");
    return openParentArea();
  }
  const player = $("player");
  let src = v.url;
  if (state.downloaded.has(v.id)) {
    const blob = await loadBlob(v.id);
    if (blob) src = URL.createObjectURL(blob);
  }
  $("playerTitle").textContent = v.title;
  $("playerDesc").textContent = v.description;
  player.src = src;
  $("playerDialog").showModal();
  player.play().catch(() => {});
}

function closePlayer() {
  const player = $("player");
  player.pause();
  if (player.src.startsWith("blob:")) URL.revokeObjectURL(player.src);
  player.removeAttribute("src");
  player.load();
  $("playerDialog").close();
}

async function startDownload(v) {
  if (!state.premium) {
    toast("Downloads are for premium. Ask a parent to unlock.");
    return openParentArea();
  }
  if (!(await askParentGate())) return;
  if (state.progress[v.id] !== undefined) return;

  state.progress[v.id] = 0;
  renderGrid();
  try {
    const res = await fetch(v.url);
    if (!res.ok) throw new Error("Bad response");
    const total = Number(res.headers.get("content-length")) || 0;
    const reader = res.body.getReader();
    const chunks = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.length;
      if (total) {
        state.progress[v.id] = Math.round((received / total) * 100);
        renderGrid();
      }
    }
    const blob = new Blob(chunks, { type: res.headers.get("content-type") || "video/mp4" });
    await saveBlob(v.id, blob);
    state.downloaded.add(v.id);
    toast(`Saved "${v.title}" for offline`);
  } catch (err) {
    console.error(err);
    toast("Download failed. Check your internet and try again.");
  } finally {
    delete state.progress[v.id];
    renderGrid();
  }
}

async function deleteDownload(v) {
  await removeBlob(v.id);
  state.downloaded.delete(v.id);
  toast("Download removed");
  renderGrid();
}

/* ---------- Parent area ---------- */
async function openParentArea() {
  if (!(await askParentGate())) return;
  updatePlanText();
  $("parentDialog").showModal();
}
function updatePlanText() {
  $("planText").textContent = state.premium
    ? "Premium is on: all videos and downloads are unlocked."
    : "Free plan: some videos are free. Premium unlocks every video and offline downloads.";
  $("subscribeBtn").textContent = state.premium ? "Switch back to free (demo)" : "Unlock premium (demo)";
}

/* ---------- Setup ---------- */
async function init() {
  renderCategories();

  try {
    const res = await fetch("videos.json");
    state.videos = await res.json();
  } catch {
    $("status").textContent = "Could not load videos. Check your internet connection.";
  }

  try {
    (await listIds()).forEach((id) => state.downloaded.add(id));
  } catch (e) {
    console.warn("IndexedDB unavailable", e);
  }

  renderGrid();

  $("search").addEventListener("input", (e) => { state.query = e.target.value; renderGrid(); });
  $("closePlayer").addEventListener("click", closePlayer);
  $("playerDialog").addEventListener("cancel", (e) => { e.preventDefault(); closePlayer(); });
  $("parentBtn").addEventListener("click", openParentArea);
  $("parentClose").addEventListener("click", () => $("parentDialog").close());
  $("subscribeBtn").addEventListener("click", () => {
    // TODO: replace with a real payment flow (Paystack / Flutterwave / Hubtel),
    // then set premium only after your server confirms payment.
    state.premium = !state.premium;
    localStorage.setItem("premium", state.premium ? "1" : "0");
    updatePlanText();
    renderGrid();
  });
  $("clearDownloads").addEventListener("click", async () => {
    for (const id of [...state.downloaded]) await removeBlob(id);
    state.downloaded.clear();
    toast("All downloads deleted");
    renderGrid();
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(console.warn);
  }
}

init();
