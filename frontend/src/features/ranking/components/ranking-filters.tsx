import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { RANKING_PERIODS, RANKING_VARIANTS, type RankingPeriod, type RankingVariantKey } from "@/features/ranking/api";
import { periodLabel, variantLabel } from "@/features/ranking/ranking-labels";
import { useMessages } from "@/i18n";
import { cn } from "@/lib/utils";

type RankingFiltersProps = {
    period: RankingPeriod;
    variantKey: RankingVariantKey;
    onPeriodChange: (next: RankingPeriod) => void;
    onVariantChange: (key: RankingVariantKey) => void;
    // At the end of the period row, e.g. the filtered count.
    trailing?: ReactNode;
};

function RankingFilters({ period, variantKey, onPeriodChange, onVariantChange, trailing }: RankingFiltersProps) {
    const m = useMessages();
    const variants = RANKING_VARIANTS[period];

    return (
        <div data-app-controls="" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
                {RANKING_PERIODS.map((p) => {
                    const active = p === period;
                    return (
                        <Button
                            key={p}
                            type="button"
                            size="xs"
                            variant={active ? "default" : "ghost"}
                            onClick={() => onPeriodChange(p)}
                            className={cn(!active && "text-muted-foreground")}
                            aria-pressed={active}
                        >
                            {periodLabel(m, p)}
                        </Button>
                    );
                })}
                {trailing && <div className="ml-auto">{trailing}</div>}
            </div>

            {variants.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5">
                    {variants.map((v) => {
                        const active = v.key === variantKey;
                        return (
                            <Button
                                key={v.key}
                                type="button"
                                size="xs"
                                variant={active ? "secondary" : "ghost"}
                                onClick={() => onVariantChange(v.key)}
                                className={cn(!active && "text-muted-foreground")}
                                aria-pressed={active}
                            >
                                {variantLabel(m, v.key)}
                            </Button>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

export default RankingFilters;
