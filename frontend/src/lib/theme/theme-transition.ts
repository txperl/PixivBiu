import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import {
    applyColorModePreference,
    type ColorMode,
    type ColorModePreference,
    type ColorModeState,
    getColorMode,
    persistColorModePreference,
    useColorMode,
    whenSystemMode,
} from "./color-mode";

// The light/dark toggle's reveal, via the View Transitions API.
//
// Dark mode is a circle around the toggle: it grows out to switch to dark and
// shrinks back in to switch to light, always, so the motion says where the
// theme is going. A click while it plays just turns it around, which is the
// same motion: one reveal at a time, and the circle's radius is how much of
// the screen is dark.
//
// The transition lives until the reveal is done. When the circle ends up
// where the reveal began (turned around all the way), the page goes back to
// its old theme underneath the snapshot that then covers the screen, so the
// swap itself is never seen, and nothing is stored.

// The radius moves like a critically damped spring, so a click mid-flight
// turns the circle around from where it is at the speed it has, within a
// frame or two, instead of replaying an eased timeline backwards (which
// first crawls back through the curve's slow tail). From rest it starts
// gently, so the circle visibly comes out of the button, then sweeps. The
// spring aims a little past the edge (OVERSHOOT, as a share of the full
// radius) and the reveal ends as it crosses, still moving, rather than
// creeping through the spring's exponential tail. A full reveal takes about
// 460 ms.
const SPRING_OMEGA = 0.0083; // natural frequency, rad/ms
const OVERSHOOT = 0.12;
// Spacing of the baked keyframes; the radius is linear in between.
const KEYFRAME_MS = 8;

// A view transition ends by itself once its pseudo-elements stop animating:
// the moment the radius runs out, a frame too early to swap the page back
// unseen. This animation keeps it open until the reveal ends it; the
// duration only bounds a reveal that somehow never lands.
const KEEP_ALIVE_MS = 60_000;

// Marks <html> while a reveal runs, naming the snapshot that shows the dark
// theme ("new" or "old"): globals.css clips that one to the circle.
const REVEAL_ATTR = "data-theme-transition";

// Marks <html> for the one style pass in which the theme flips, switching
// CSS transitions off (globals.css), so colors change at once instead of
// every `transition-colors` element fading at its own pace.
const SWITCHING_ATTR = "data-theme-switching";

// The frost sidebars are a translucent tint over the native window material
// (styles/desktop.css), and that material can't be part of a view
// transition: switched with the page, it would flip the sidebars at once,
// ahead of the circle. So the theme is persisted (which is what moves the
// material, desktop/src/theme.ts) only once a reveal has landed, and while it
// plays the sidebars are painted opaque (--frost-cover: 1) on both sides of
// the circle; afterwards the cover fades out onto the real frost, but only
// once the material has switched: fading onto it in its old appearance shows
// the wrong frost for a moment and then snaps (a flash).
const COVER_PROPERTY = "--frost-cover";
const COVER_FADE_MS = 350;
// The material's switch is signalled by prefers-color-scheme (see
// whenSystemMode); this bounds a signal that never comes.
const MATERIAL_WAIT_MS = 1500;
// After the signal, time for the window server to repaint the material.
const MATERIAL_SETTLE_MS = 100;

interface Reveal {
    // What the page goes back to if the reveal ends where it began: the
    // preference, so `system` keeps following the OS.
    from: ColorModeState;
    to: ColorMode;
    // Where the circle is going right now; clicks flip it.
    heading: ColorMode;
    // The radius that covers the whole viewport, px.
    full: number;
    // The pseudo-element the circle clips: the dark snapshot.
    pseudoElement: string;
    // The spring currently driving the radius, and its animation.
    spring: Spring | null;
    motion: Animation | null;
    keepAlive: Animation | null;
    landed: boolean;
    // Clicks that came between landing and the transition ending (odd = one
    // more toggle once it has).
    queued: boolean;
    trigger: Element;
    // Ends the reveal's document listeners.
    listening: AbortController;
}

// A critically damped spring from x0 (px) with velocity v0 (px/ms) toward
// target.
interface Spring {
    x0: number;
    v0: number;
    target: number;
}

function springAt({ x0, v0, target }: Spring, t: number): { x: number; v: number } {
    const c1 = x0 - target;
    const c2 = v0 + SPRING_OMEGA * c1;
    const decay = Math.exp(-SPRING_OMEGA * t);
    return {
        x: target + (c1 + c2 * t) * decay,
        v: (c2 - SPRING_OMEGA * (c1 + c2 * t)) * decay,
    };
}

let active: Reveal | null = null;
const listeners = new Set<() => void>();

function notify(): void {
    for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

function revealTarget(): ColorMode | null {
    return active?.heading ?? null;
}

// useColorModeTarget is the mode the toggle shows: where a running reveal is
// heading, so a click that turns it around flips the icon at once; otherwise
// the page's mode.
export function useColorModeTarget(): ColorMode {
    const { mode } = useColorMode();
    return useSyncExternalStore(subscribe, revealTarget) ?? mode;
}

// switchTheme runs `update` with CSS transitions off. Styles are resolved
// before the guard lifts, so lifting it starts none for the colors that
// already changed.
function switchTheme(update: () => void): void {
    const root = document.documentElement;
    root.setAttribute(SWITCHING_ATTR, "");
    flushSync(update);
    window.getComputedStyle(root).getPropertyValue("color");
    root.removeAttribute(SWITCHING_ATTR);
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

// While a view transition runs, the document element takes every pointer
// event (pointer-events on the pseudo-elements doesn't change that), so the
// controls under the pointer never see one; a press that starts during the
// transition and ends after it gets no click at all, the click going to the
// element both share. The page doesn't move meanwhile, so a press inside one
// of `targets` belongs to it: claimPresses runs its action at the press, at
// once, and drops the click that ends it. Keyboard activation reaches the
// focused control directly.
interface PressTarget {
    box: DOMRect;
    press: () => void;
}

function claimPresses(targets: PressTarget[], signal: AbortSignal): void {
    const root = document.documentElement;
    document.addEventListener(
        "pointerdown",
        (event) => {
            if (event.target !== root || event.button !== 0) return;
            const hit = targets.find(
                ({ box }) =>
                    event.clientX >= box.left &&
                    event.clientX <= box.right &&
                    event.clientY >= box.top &&
                    event.clientY <= box.bottom,
            );
            if (!hit) return;
            event.stopPropagation();
            dropClick(event.pointerId);
            hit.press();
        },
        { capture: true, signal },
    );
}

// dropClick swallows the click that ends a claimed press, whether that comes
// during the transition or after it (it targets the document element either
// way). The click follows the release in the same task.
function dropClick(pointerId: number): void {
    const root = document.documentElement;
    const listening = new AbortController();
    const options = { capture: true, signal: listening.signal };
    document.addEventListener(
        "click",
        (event) => {
            if (event.target === root) event.stopPropagation();
            listening.abort();
        },
        options,
    );
    const released = (event: PointerEvent) => {
        if (event.pointerId === pointerId) window.setTimeout(() => listening.abort());
    };
    document.addEventListener("pointerup", released, options);
    document.addEventListener("pointercancel", released, options);
}

// Marks <html> while a crossfade runs: globals.css times it and keeps the
// theme controls ([data-theme-control]) out of it.
const CROSSFADE_ATTR = "data-theme-crossfade";

// The running crossfade, and what to run once it has played.
let crossfading: { done: (() => void)[] } | null = null;

// The Settings controls that change the theme; presses on them mid-crossfade
// are theirs.
function themeControls(): PressTarget[] {
    return Array.from(
        document.querySelectorAll<HTMLElement>("[data-theme-control] :is(button, [role='radio'])"),
        (element) => ({ box: element.getBoundingClientRect(), press: () => element.click() }),
    );
}

// crossfade runs `update` behind a short crossfade of the whole page. The
// browser blends a snapshot of the page before and after on the compositor,
// so the motion costs the main thread nothing and keeps its frame rate; the
// colours flip once underneath (switchTheme). The incoming page is live, so a
// change made while it plays goes straight into it, without restarting the
// crossfade (which would first snap to the change before). `done` runs once
// the crossfade has played. Instant with reduced motion, without the API, or
// while a reveal plays (one view transition at a time).
function crossfade(update: () => void, done?: () => void): void {
    if (crossfading) {
        switchTheme(update);
        if (done) crossfading.done.push(done);
        return;
    }
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!document.startViewTransition || reduced || active) {
        switchTheme(update);
        done?.();
        return;
    }
    const root = document.documentElement;
    const running = { done: done ? [done] : [] };
    crossfading = running;
    const presses = new AbortController();
    claimPresses(themeControls(), presses.signal);
    root.setAttribute(CROSSFADE_ATTR, "");
    const transition = document.startViewTransition(() => switchTheme(update));
    const settle = () => {
        presses.abort();
        root.removeAttribute(CROSSFADE_ATTR);
        crossfading = null;
        for (const callback of running.done) callback();
    };
    transition.finished.then(settle, settle);
}

// crossfadeTheme crossfades to a colour change other than light/dark, such as
// the seed colour.
export function crossfadeTheme(update: () => void): void {
    crossfade(update);
}

// crossfadeColorMode crossfades between light and dark (Settings; the home
// toggle has its reveal). As in the reveal, the frost sidebars are painted
// opaque in the new snapshot and the preference, which is what switches
// their native material (desktop/src/theme.ts), is stored only once the
// crossfade has played; then the cover lifts onto the new material.
export function crossfadeColorMode(preference: ColorModePreference): void {
    const root = document.documentElement;
    const from = getColorMode().mode;
    crossfade(
        () => {
            applyColorModePreference(preference);
            if (root.hasAttribute("data-frost") && getColorMode().mode !== from) {
                root.style.setProperty(COVER_PROPERTY, "1");
            }
        },
        () => {
            // A later choice has replaced this one; it stores itself.
            if (getColorMode().preference !== preference) return;
            void persistColorModePreference(preference).then(() => liftFrostCover(getColorMode().mode));
        },
    );
}

// liftFrostCover fades the cover onto the frost once the native material
// shows `mode`, the page's settled mode.
async function liftFrostCover(mode: ColorMode): Promise<void> {
    const root = document.documentElement;
    // Not frosted (browsers): nothing to wait for.
    if (!root.style.getPropertyValue(COVER_PROPERTY)) return;
    await whenSystemMode(mode, MATERIAL_WAIT_MS);
    await nextFrame();
    await nextFrame();
    await new Promise((resolve) => window.setTimeout(resolve, MATERIAL_SETTLE_MS));
    // A newer reveal has taken the cover over.
    if (active || !root.style.getPropertyValue(COVER_PROPERTY)) return;
    // The animation holds the cover while the underlying value is already back
    // to the registered initial 0, so nothing lingers when it ends.
    root.animate({ [COVER_PROPERTY]: ["1", "0"] }, { duration: COVER_FADE_MS, easing: "ease-in-out" });
    root.style.removeProperty(COVER_PROPERTY);
}

// drive sets the circle moving from radius x (px) at velocity v (px/ms)
// toward the reveal's heading: grown past the viewport for dark, shrunk to
// nothing for light. The spring's path is baked into keyframes up to the
// moment it crosses that edge, when the reveal lands.
function drive(reveal: Reveal, x: number, v: number): void {
    const turning = reveal.motion !== null;
    const dark = reveal.heading === "dark";
    const edge = dark ? reveal.full : 0;
    const spring: Spring = { x0: x, v0: v, target: dark ? reveal.full * (1 + OVERSHOOT) : -reveal.full * OVERSHOOT };
    const crossed = (r: number) => (dark ? r >= edge : r <= edge);
    const frames: string[] = [];
    let t = 0;
    // Bounded: the spring settles on a target past the edge, so it crosses.
    for (; t < 2000; t += KEYFRAME_MS) {
        const r = springAt(spring, t).x;
        if (crossed(r)) break;
        frames.push(`${r}px`);
    }
    reveal.motion?.cancel();
    if (frames.length === 0) {
        // Already at the edge (turned around before it moved).
        reveal.motion = null;
        land(reveal);
        return;
    }
    frames.push(`${edge}px`);
    // The radius, not clip-path: see globals.css for why.
    const motion = document.documentElement.animate(
        { "--theme-reveal-r": frames },
        { duration: t, fill: "both", pseudoElement: reveal.pseudoElement },
    );
    // A turn starts now, from where the circle is now: not on the next frame
    // (pending), which would hold it still for one.
    if (turning) motion.startTime = document.timeline.currentTime;
    motion.onfinish = () => land(reveal);
    reveal.spring = spring;
    reveal.motion = motion;
}

function turnAround(reveal: Reveal): void {
    if (reveal.landed) {
        reveal.queued = !reveal.queued;
        return;
    }
    reveal.heading = reveal.heading === "dark" ? "light" : "dark";
    notify();
    // Before `ready` nothing moves yet; it starts in the current direction
    // once it does.
    if (!reveal.spring || !reveal.motion) return;
    const { x, v } = springAt(reveal.spring, Number(reveal.motion.currentTime ?? 0));
    drive(reveal, x, v);
}

// land settles the page on the theme the circle ended at and lets the
// transition end.
function land(reveal: Reveal): void {
    if (reveal.landed) return;
    reveal.landed = true;
    // Back where it began: the static old snapshot covers the screen, so the
    // live page can go back underneath it.
    if (reveal.heading !== reveal.to) switchTheme(() => applyColorModePreference(reveal.from.preference));
    reveal.keepAlive?.cancel();
}

async function finish(reveal: Reveal): Promise<void> {
    const root = document.documentElement;
    // Normally landed already; not when the browser ended the transition
    // early (e.g. the window was hidden).
    land(reveal);
    reveal.listening.abort();
    reveal.motion?.cancel();
    root.removeAttribute(REVEAL_ATTR);
    root.style.removeProperty("--theme-reveal-x");
    root.style.removeProperty("--theme-reveal-y");
    active = null;
    notify();
    if (reveal.queued) toggleColorMode(reveal.trigger);
    // Turned around all the way, the native material never moved.
    if (reveal.heading === reveal.to) await persistColorModePreference(reveal.to);
    await liftFrostCover(reveal.heading);
}

// toggleColorMode switches light ⇄ dark with the circle around `trigger`
// (the toggle), or turns a running reveal around. Falls back to an instant
// switch when the View Transitions API is missing or the user prefers
// reduced motion.
export function toggleColorMode(trigger: Element): void {
    if (active) {
        turnAround(active);
        return;
    }
    const from = getColorMode();
    const to: ColorMode = from.mode === "dark" ? "light" : "dark";
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!document.startViewTransition || reduced) {
        switchTheme(() => applyColorModePreference(to));
        void persistColorModePreference(to);
        return;
    }

    const root = document.documentElement;
    const box = trigger.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const fullRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const darkSnapshot = to === "dark" ? "new" : "old";
    const reveal: Reveal = {
        from,
        to,
        heading: to,
        full: fullRadius,
        pseudoElement: `::view-transition-${darkSnapshot}(root)`,
        spring: null,
        motion: null,
        keepAlive: null,
        landed: false,
        queued: false,
        trigger,
        listening: new AbortController(),
    };
    active = reveal;
    notify();

    // A press on the toggle while the reveal plays turns it around.
    claimPresses([{ box, press: () => turnAround(reveal) }], reveal.listening.signal);

    root.style.setProperty("--theme-reveal-x", `${x}px`);
    root.style.setProperty("--theme-reveal-y", `${y}px`);
    root.setAttribute(REVEAL_ATTR, darkSnapshot);

    const frosted = root.hasAttribute("data-frost");
    // The dark snapshot is the top layer, so its sidebars must be opaque too;
    // leaving dark, that is the old snapshot, captured from the page as it is
    // now.
    if (frosted && darkSnapshot === "old") switchTheme(() => root.style.setProperty(COVER_PROPERTY, "1"));
    const transition = document.startViewTransition(() =>
        switchTheme(() => {
            if (frosted) root.style.setProperty(COVER_PROPERTY, "1");
            applyColorModePreference(to);
        }),
    );
    transition.ready.then(
        () => {
            reveal.keepAlive = root.animate(
                { opacity: [1, 1] },
                { duration: KEEP_ALIVE_MS, pseudoElement: "::view-transition" },
            );
            // From rest, at the size the dark snapshot starts at.
            drive(reveal, to === "dark" ? 0 : fullRadius, 0);
        },
        () => {
            // Skipped before it started; `finished` settles it.
        },
    );
    const settle = () => finish(reveal);
    transition.finished.then(settle, settle);
}
