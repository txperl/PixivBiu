import Segmented from "@/components/segmented";
import FilterRow from "@/features/filter/components/filter-row";
import type { Restrict } from "@/features/illusts/api";
import { useMessages } from "@/i18n";

type Props = {
    restrict: Restrict;
    onRestrictChange: (v: Restrict) => void;
};

function FollowingSpecialFilters({ restrict, onRestrictChange }: Props) {
    const m = useMessages();
    return (
        <FilterRow label={m.filter_following_scope_label()}>
            <Segmented
                aria-label={m.filter_following_scope_label()}
                size="sm"
                fill
                value={restrict}
                items={[
                    { value: "public", label: m.filter_following_scope_public() },
                    { value: "private", label: m.filter_following_scope_private() },
                ]}
                onChange={onRestrictChange}
            />
        </FilterRow>
    );
}

export default FollowingSpecialFilters;
