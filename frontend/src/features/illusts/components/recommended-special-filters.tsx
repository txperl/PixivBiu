import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import FilterRow, { filterFieldClass } from "@/features/filter/components/filter-row";
import type { IllustType } from "@/features/illusts/api";
import { useMessages } from "@/i18n";

type Props = {
    type: IllustType | undefined;
    onTypeChange: (v: IllustType | undefined) => void;
};

function RecommendedSpecialFilters({ type, onTypeChange }: Props) {
    const m = useMessages();
    const typeItems = [
        { value: "__any__", label: m.common_all() },
        { value: "illust", label: m.common_illust() },
        { value: "manga", label: m.common_manga() },
    ] as const;

    return (
        <FilterRow label={m.filter_illust_type_label()}>
            <Select
                items={typeItems}
                value={type ?? "__any__"}
                onValueChange={(v) => {
                    if (typeof v !== "string") return;
                    onTypeChange(v === "__any__" ? undefined : (v as IllustType));
                }}
            >
                <SelectTrigger size="sm" className={filterFieldClass(type !== undefined)}>
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectGroup>
                        {typeItems.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value} className="text-xs">
                                {opt.label}
                            </SelectItem>
                        ))}
                    </SelectGroup>
                </SelectContent>
            </Select>
        </FilterRow>
    );
}

export default RecommendedSpecialFilters;
