import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

function player() {
  const elements = new Map();
  function element() {
    const classes = new Set();
    const handlers = new Map();
    const attributes = new Map();
    return {
      classList: { toggle(name, value) { value ? classes.add(name) : classes.delete(name); }, contains: name => classes.has(name) },
      addEventListener(name, handler) { handlers.set(name, handler); },
      emit(name, event = {}) { handlers.get(name)?.(event); },
      setAttribute(name, value) { attributes.set(name, value); },
      getAttribute: name => attributes.get(name) || "",
      removeAttribute(name) { attributes.delete(name); },
      replaceChildren(...children) { this.children = children; },
      contains: () => false,
    };
  }
  const document = element();
  document.getElementById = id => {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  };
  document.createElement = element;
  const audio = document.getElementById("bg-music");
  let plays = 0, pauses = 0, loads = 0, blocked = false;
  audio.paused = true;
  audio.pause = () => { pauses++; audio.paused = true; };
  audio.load = () => loads++;
  audio.play = () => {
    plays++;
    if (blocked) return Promise.reject(Object.assign(new Error("Gesture required"), { name: "NotAllowedError" }));
    audio.paused = false;
    return Promise.resolve();
  };
  const initialMusic = { enabled: true, mode: "audio", src: "/api/music?id=saved-song", title: "Saved song" };
  const window = { WEDDING_INITIAL_MUSIC: initialMusic, resolveWeddingMusic: music => ({ ...music }) };
  const context = vm.createContext({ window, document, URL, activeTpl: { music: { ...initialMusic, src: "old-default.mp3" } } });
  const source = fs.readFileSync(new URL("../script.js", import.meta.url), "utf8");
  vm.runInContext(source.slice(source.indexOf("  const introOverlay ="), source.indexOf("  function createBlossoms()")), context);
  return {
    run: code => vm.runInContext(code, context), initialMusic, audio, document,
    element: id => document.getElementById(id), counts: () => ({ plays, pauses, loads }),
    block(value) { blocked = value; },
  };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test("saved music is selected before opening and identical cloud refresh does not interrupt playback", async () => {
  const app = player();
  assert.equal(app.audio.src, app.initialMusic.src);
  assert.equal(app.counts().plays, 0);
  app.run("tryPlayMusic()");
  await settle();
  const before = app.counts();
  await app.run("applyMusicConfig({music: window.WEDDING_INITIAL_MUSIC})");
  assert.deepEqual(app.counts(), before);
  assert.equal(app.audio.paused, false);
});

test("a rejected play offers an audio-only retry and deliberate pause prevents automatic retry", async () => {
  const app = player();
  const button = app.element("music-play-fallback");
  app.block(true);
  app.run("tryPlayMusic()");
  await settle();
  assert.equal(app.run("isMusicPlaying"), false);
  assert.equal(button.classList.contains("hidden"), false);
  app.block(false);
  button.emit("click", { stopPropagation() {} });
  await settle();
  assert.equal(app.run("isMusicPlaying"), true);
  assert.equal(button.classList.contains("hidden"), true);
  assert.equal(app.element("music-widget-frame-wrap").children, undefined);
  app.run("pauseActiveMusic()");
  const before = app.counts().plays;
  app.document.emit("click", { isTrusted: true, target: {} });
  assert.equal(app.counts().plays, before);
});

test("another trusted tap retries blocked background audio without opening video", async () => {
  const app = player();
  app.block(true);
  app.run("tryPlayMusic()");
  await settle();
  app.block(false);
  app.document.emit("click", { isTrusted: true, target: {} });
  await settle();
  assert.equal(app.run("isMusicPlaying"), true);
  assert.equal(app.run("widgetPopoverOpen"), false);
});
