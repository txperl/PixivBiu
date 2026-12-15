import { STARTUP_LOGO } from "./startup-logo";

// Pre-core presentation: the app icon with light sweeping its star, and a
// transitions-dev Texts reveal for the status line. The fixed script is
// hash-authorized only on the authored startup document.
export const STARTUP_SCRIPT = `
const block = document.querySelector(".startup .t-stagger");
if (block) {
    const delay = parseFloat(getComputedStyle(document.documentElement)
        .getPropertyValue("--startup-status-delay"));
    function showText() {
        block.classList.remove("is-hiding");
        block.classList.remove("is-shown");
        void block.offsetHeight;
        block.classList.add("is-shown");
    }
    const timer = setTimeout(showText, delay);
    window.addEventListener("pagehide", () => clearTimeout(timer), { once: true });
}
`;

export function startupScreen(): string {
    return `<style>
:root {
  --stagger-dur: 500ms;
  --stagger-distance: 12px;
  --stagger-stagger: 40ms;
  --stagger-blur: 3px;
  --stagger-ease: cubic-bezier(0.22, 1, 0.36, 1);
}

/* Lines start translated down + blurred + invisible; .is-shown
   on the parent flips them to their resting state. The second
   line's transition-delay holds it back by --stagger-stagger
   so the eye lands on the headline first. */
.t-stagger-line {
  display: block;
  opacity: 0;
  transform: translateY(var(--stagger-distance));
  filter: blur(var(--stagger-blur));
  transition:
    opacity   var(--stagger-dur) var(--stagger-ease),
    transform var(--stagger-dur) var(--stagger-ease),
    filter    var(--stagger-dur) var(--stagger-ease);
  will-change: transform, opacity, filter;
}
.t-stagger-line--2 { transition-delay: var(--stagger-stagger); }

.t-stagger.is-shown .t-stagger-line {
  opacity: 1;
  transform: translateY(0);
  filter: blur(0);
}
/* Exit decouples from the stagger: same fade for every line,
   no Y return, no blur — so the disappearance reads as a
   single quiet fade instead of a reverse reveal. */
.t-stagger.is-hiding .t-stagger-line {
  opacity: 0;
  transform: translateY(0);
  filter: blur(0);
  transition:
    opacity 200ms ease,
    transform 0s linear,
    filter 0s linear;
  transition-delay: 0s;
}

@media (prefers-reduced-motion: reduce) {
  .t-stagger-line { transition: none !important; }
}

        :root {
            --startup-status-delay: 3000ms;
        }
        .startup {
            box-sizing: border-box;
            min-height: calc(100dvh - var(--chrome-height));
            display: grid;
            place-items: center;
            padding: 32px;
        }
        .startup-content { position: relative; }
        /* The icon settles in once; then a highlight sweeps its star every
           2s (startup-logo.ts animates it) while everything else holds still. */
        .startup-logo {
            display: block;
            width: 64px;
            height: 64px;
            animation: startup-logo-in 500ms var(--stagger-ease) both;
        }
        @keyframes startup-logo-in {
            from { opacity: 0; transform: scale(0.96); }
        }
        .startup-status {
            position: absolute;
            top: calc(100% + 24px);
            left: 50%;
            transform: translateX(-50%);
            width: max-content;
            max-width: calc(100vw - 64px);
            text-align: center;
            color: var(--shell-page-muted);
            font-size: 13px;
        }
        .startup-status p { margin: 0; }
        /* The icon keeps its colours in forced-colors mode; both modes hold it
           still. The sheen is SMIL, which the media query cannot pause. */
        @media (prefers-reduced-motion: reduce), (forced-colors: active) {
            .startup-logo { animation: none; }
            .startup-logo-sheen { display: none; }
        }
        @media (forced-colors: active) {
            .startup-status { color: CanvasText; }
            .startup-logo { forced-color-adjust: none; }
            .t-stagger-line { transition: none !important; }
        }
    </style>
    <main class="startup">
        <div class="startup-content">
            ${STARTUP_LOGO}
            <div class="startup-status t-stagger" role="status">
                <p class="t-stagger-line t-stagger-line--1">Opening PixivBiu…</p>
            </div>
        </div>
    </main>
    <script>${STARTUP_SCRIPT}</script>`;
}
