import type { useMessages } from "@/i18n";
import { periodOf, type RankingMode, type RankingPeriod, type RankingVariantKey, variantKeyOf } from "./api";

type Messages = ReturnType<typeof useMessages>;

export function periodLabel(m: Messages, period: RankingPeriod): string {
    switch (period) {
        case "day":
            return m.ranking_period_day();
        case "week":
            return m.ranking_period_week();
        case "month":
            return m.ranking_period_month();
    }
}

export function variantLabel(m: Messages, key: RankingVariantKey): string {
    switch (key) {
        case "all":
            return m.ranking_variant_all();
        case "male":
            return m.ranking_variant_male();
        case "female":
            return m.ranking_variant_female();
        case "manga":
            return m.common_manga();
        case "r18":
            return "R-18";
        case "male_r18":
            return m.ranking_variant_male_r18();
        case "female_r18":
            return m.ranking_variant_female_r18();
        case "original":
            return m.ranking_variant_original();
        case "rookie":
            return m.ranking_variant_rookie();
        case "r18g":
            return "R-18G";
    }
}

/** One ranking's full name, e.g. "Daily · For men". */
export function rankingLabel(m: Messages, mode: RankingMode): string {
    const period = periodLabel(m, periodOf(mode));
    const variant = variantKeyOf(mode);
    return variant === "all" ? period : `${period} · ${variantLabel(m, variant)}`;
}
