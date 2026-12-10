import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

type NoticeProps = ComponentProps<"div"> & {
    // warning: something to fix or know before going on; error: it failed.
    tone: "warning" | "error";
};

const TONES = {
    warning: "bg-tertiary/10 text-tertiary",
    error: "bg-destructive/10 text-destructive",
} as const;

// The one inline banner for a message inside a form or panel. It appears in
// response to what the user did, so screen readers announce it.
function Notice({ tone, className, ...props }: NoticeProps) {
    return (
        <div
            role={tone === "error" ? "alert" : "status"}
            className={cn("rounded-lg px-3 py-2 text-sm leading-snug", TONES[tone], className)}
            {...props}
        />
    );
}

export default Notice;
