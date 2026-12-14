import type { SVGProps } from "react";

// Pixiv's "p", from its mark in Simple Icons (CC0), without the square: a quiet
// glyph in currentColor among the line icons. Size it with `size`, as HugeiconsIcon.
function PixivIcon({ size = 16, ...props }: SVGProps<SVGSVGElement> & { size?: number }) {
    return (
        <svg viewBox="6.35 5.46 12.35 14.07" width={size} height={size} aria-hidden="true" {...props}>
            <path
                fill="currentColor"
                fillRule="evenodd"
                d="M6.723 5.465h.904a.37.37 0 0 1 .31.17l.752 1.17a6.172 6.172 0 0 1 10.01 4.834 6.172 6.172 0 0 1-9.394 5.265v2.016a.37.37 0 0 1-.37.367H6.724a.37.37 0 0 1-.37-.367V5.834a.37.37 0 0 1 .37-.37ZM12.527 8.416a3.222 3.222 0 1 0-.002 6.443 3.222 3.222 0 0 0 .002-6.443Z"
            />
        </svg>
    );
}

export default PixivIcon;
