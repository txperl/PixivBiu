import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

// The root of every routed page: one inset and one vertical rhythm, so moving
// between sections never shifts the content edge.
function Page({ className, ...props }: ComponentProps<"div">) {
    return <div className={cn("relative flex flex-col gap-4 px-7 pt-7 pb-7", className)} {...props} />;
}

export default Page;
