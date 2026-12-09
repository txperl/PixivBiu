import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import type { ComponentProps, ReactNode } from "react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

export type LineTabItem<T extends string> = { value: T; label: string; icon?: IconSvgElement };

type LineTabsProps<T extends string> = Omit<ComponentProps<typeof Tabs>, "value" | "onValueChange" | "children"> & {
    value: T;
    onValueChange: (value: T) => void;
    items: ReadonlyArray<LineTabItem<T>>;
    // Controls at the trailing end of the bar, e.g. refresh.
    trailing?: ReactNode;
    // Rendered under the bar, inside the tabs root (so it shares a sticky root).
    children?: ReactNode;
};

// The underlined section bar above a list. The active indicator sits on the
// bar's bottom border.
function LineTabs<T extends string>({
    value,
    onValueChange,
    items,
    trailing,
    children,
    className,
    ...props
}: LineTabsProps<T>) {
    return (
        <Tabs
            value={value}
            onValueChange={(next) => onValueChange(next as T)}
            className={cn("gap-0", className)}
            {...props}
        >
            <div data-app-controls="" className="flex min-w-0 items-center gap-2 border-muted/60 border-b">
                <TabsList
                    variant="line"
                    className="scrollbar-none -mb-px h-12 min-w-0 flex-1 justify-start gap-0 overflow-x-auto"
                >
                    {items.map((item) => (
                        <TabsTrigger
                            key={item.value}
                            value={item.value}
                            className="h-full flex-none px-4 text-sm after:bottom-[-3px] data-active:text-primary data-active:after:h-[3px] data-active:after:bg-primary"
                        >
                            {item.icon && <HugeiconsIcon icon={item.icon} size={16} strokeWidth={1.5} />}
                            {item.label}
                        </TabsTrigger>
                    ))}
                </TabsList>
                {trailing}
            </div>
            {children}
        </Tabs>
    );
}

export default LineTabs;
