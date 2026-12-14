import { type SVGProps, useId } from "react";

// A work's page count at badge size: two sheets outlined 1 unit thick on a
// 10-unit grid, so at 10px every edge lands on a whole pixel (a stroked icon
// at a fractional scale blurs). The back sheet shows only its edge, cut 1 unit
// clear of the front one.
function PagesIcon({ size = 10, ...props }: SVGProps<SVGSVGElement> & { size?: number }) {
    const cut = useId();
    return (
        <svg viewBox="0 0 10 10" width={size} height={size} fill="currentColor" aria-hidden="true" {...props}>
            <mask id={cut}>
                <rect width="10" height="10" fill="#fff" />
                <rect x="-1" y="1" width="10" height="10" rx="2.5" fill="#000" />
            </mask>
            <path
                mask={`url(#${cut})`}
                fillRule="evenodd"
                d="M3.75 0h4.5A1.75 1.75 0 0 1 10 1.75v4.5A1.75 1.75 0 0 1 8.25 8h-4.5A1.75 1.75 0 0 1 2 6.25v-4.5A1.75 1.75 0 0 1 3.75 0ZM3.9 1A.9.9 0 0 0 3 1.9v4.2a.9.9 0 0 0 .9.9h4.2a.9.9 0 0 0 .9-.9V1.9A.9.9 0 0 0 8.1 1Z"
            />
            <path
                fillRule="evenodd"
                d="M1.75 2h4.5A1.75 1.75 0 0 1 8 3.75v4.5A1.75 1.75 0 0 1 6.25 10h-4.5A1.75 1.75 0 0 1 0 8.25v-4.5A1.75 1.75 0 0 1 1.75 2ZM1.9 3a.9.9 0 0 0-.9.9v4.2a.9.9 0 0 0 .9.9h4.2a.9.9 0 0 0 .9-.9V3.9a.9.9 0 0 0-.9-.9Z"
            />
        </svg>
    );
}

export default PagesIcon;
