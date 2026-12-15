import { useId } from "react";
import { CONTROL_REST, CONTROL_SELECTED } from "@/components/ui/control-styles";
import { cn } from "@/lib/utils";

// A boxed field of the filter panel (selects, the date and tag inputs): the
// 34px of every control row, a 10px radius and no edge until focus. It rests
// until its value differs from the one Reset restores, then fills as a chosen
// chip does (control-styles.ts). Input and SelectTrigger tint themselves in the
// dark (the trigger on hover too), so the fill is restated there.
const FILTER_FIELD =
    "h-[34px] w-full rounded-[10px] border border-transparent px-3 text-xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 data-[size=sm]:h-[34px] data-[size=sm]:rounded-[10px] md:text-xs";
const FILTER_FIELD_REST = cn(CONTROL_REST, "dark:bg-control dark:hover:bg-control");
const FILTER_FIELD_SET = cn(CONTROL_SELECTED, "dark:bg-primary dark:hover:bg-primary [&_svg]:text-primary-foreground");

export function filterFieldClass(set = false) {
    return cn(FILTER_FIELD, set ? FILTER_FIELD_SET : FILTER_FIELD_REST);
}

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
