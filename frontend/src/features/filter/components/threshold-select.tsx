import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { filterFieldClass } from "./filter-row";

type ThresholdSelectProps<T extends number> = {
    value: T;
    options: ReadonlyArray<T>;
    formatOption: (v: T) => string;
    onChange: (v: T) => void;
    // Not at its reset value: the field fills (filter-row.tsx).
    set: boolean;
    "aria-labelledby"?: string;
};

function ThresholdSelect<T extends number>({
    value,
    options,
    formatOption,
    onChange,
    set,
    ...aria
}: ThresholdSelectProps<T>) {
    const items = options.map((v) => ({ value: String(v), label: formatOption(v), raw: v }));
    return (
        <Select
            items={items}
            value={String(value)}
            onValueChange={(v) => {
                if (typeof v !== "string") return;
                const next = Number(v) as T;
                if ((options as readonly number[]).includes(next)) onChange(next);
            }}
        >
            <SelectTrigger size="sm" className={filterFieldClass(set)} {...aria}>
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectGroup>
                    {items.map((item) => (
                        <SelectItem key={item.value} value={item.value} className="text-xs">
                            {item.label}
                        </SelectItem>
                    ))}
                </SelectGroup>
            </SelectContent>
        </Select>
    );
}

export default ThresholdSelect;
