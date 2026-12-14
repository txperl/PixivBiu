import type { ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

// The field at the top of a bookmark-tag popover (the editor and the tag
// directory): 32px, on the page surface, a primary edge when focused.
function BookmarkTagField({ className, ...props }: ComponentProps<typeof Input>) {
    return (
        <Input
            className={cn(
                "h-8 rounded-lg border-foreground/15 bg-background text-[13px] focus-visible:border-primary/55 focus-visible:ring-0 disabled:bg-background md:text-[13px] dark:bg-background",
                className,
            )}
            {...props}
        />
    );
}

export default BookmarkTagField;
