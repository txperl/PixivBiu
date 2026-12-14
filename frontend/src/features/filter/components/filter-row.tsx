import { useId } from "react";

// The boxed fields of the filter panel (selects, the date and tag inputs): one
// height, radius and quiet surface, as on the website's panel. Overrides both
// the Input/Button sizing and SelectTrigger's data-size variants.
export const FILTER_FIELD_CLASS =
    "h-[34px] w-full rounded-[10px] border-hairline bg-card px-3 font-normal text-xs data-[size=sm]:h-[34px] data-[size=sm]:rounded-[10px] md:text-xs dark:bg-card";

type Props = {
    label: string;
    // Receives the label's id, for controls that name themselves by it.
    children: React.ReactNode | ((labelId: string) => React.ReactNode);
};

function FilterRow({ label, children }: Props) {
    const labelId = useId();
    return (
        <div className="flex flex-col gap-[7px]">
            <div id={labelId} className="text-muted-foreground text-xs">
                {label}
            </div>
            {typeof children === "function" ? children(labelId) : children}
        </div>
    );
}

export default FilterRow;
