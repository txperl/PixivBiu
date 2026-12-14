import Chip from "@/components/chip";
import { cn } from "@/lib/utils";

export type ChipOption<T extends string> = {
    value: T;
    label: string;
};

type CheckChipGroupProps<T extends string> = {
    values: ReadonlyArray<T>;
    options: ReadonlyArray<ChipOption<T>>;
    onChange: (next: ReadonlyArray<T>) => void;
    className?: string;
    "aria-labelledby"?: string;
};

function CheckChipGroup<T extends string>({ values, options, onChange, className, ...aria }: CheckChipGroupProps<T>) {
    const toggle = (v: T) => {
        const has = values.includes(v);
        onChange(has ? values.filter((x) => x !== v) : [...values, v]);
    };
    return (
        <fieldset {...aria} className={cn("flex min-w-0 flex-wrap gap-2", className)}>
            {options.map((opt) => (
                <Chip key={opt.value} pressed={values.includes(opt.value)} onClick={() => toggle(opt.value)}>
                    {opt.label}
                </Chip>
            ))}
        </fieldset>
    );
}

export default CheckChipGroup;
