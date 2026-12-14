import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { useId } from "react";
import Segmented from "@/components/segmented";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useMessages } from "@/i18n";
import { type ColorModePreference, useColorMode } from "@/lib/theme/color-mode";
import { schemePrimary } from "@/lib/theme/dynamic-color";
import { SEED_COLORS, type SeedColorId, setSeedColor, useSeedColor } from "@/lib/theme/seed-color";
import { crossfadeColorMode, crossfadeTheme } from "@/lib/theme/theme-transition";
import {
    setWindowMaterial,
    useWindowMaterial,
    type WindowMaterial,
    windowMaterialSupported,
} from "@/lib/theme/window-material";
import { SettingsRow } from "./settings-row";

// Appearance: light/dark, the theme colour and, where the desktop shell can
// draw it, the window material. All are local preferences (lib/theme), not
// backend settings, so they apply at once and need no save.
export function AppearanceSettings() {
    return (
        <>
            <ColorModeRow />
            <SeedColorRow />
            {windowMaterialSupported() && <WindowMaterialRow />}
        </>
    );
}

// Both crossfade (theme-transition.ts). data-theme-control keeps each control
// out of it, live over the fading page, so its own motion (the sliding pill,
// the growing ring) plays as anywhere else and a press on it mid-crossfade
// lands; data-theme-motion keeps that motion running in the pass where the
// colours flip with transitions off (globals.css).
function ColorModeRow() {
    const m = useMessages();
    const labelId = useId();
    const { preference } = useColorMode();
    const items = [
        { value: "system", label: m.settings_color_mode_system() },
        { value: "light", label: m.settings_color_mode_light() },
        { value: "dark", label: m.settings_color_mode_dark() },
    ];
    return (
        <SettingsRow label={m.settings_color_mode()} labelId={labelId}>
            <div data-theme-motion data-theme-control="mode" className="@lg:w-auto w-full">
                <Segmented
                    items={items}
                    value={preference}
                    aria-labelledby={labelId}
                    onChange={(next) => crossfadeColorMode(next as ColorModePreference)}
                    className="grid @lg:inline-grid @lg:w-auto w-full"
                />
            </div>
        </SettingsRow>
    );
}

// One swatch per seed, each showing the primary colour its scheme would give
// in the current mode.
function SeedColorRow() {
    const m = useMessages();
    const labelId = useId();
    const seed = useSeedColor();
    const { mode } = useColorMode();
    const names: Record<SeedColorId, string> = {
        terracotta: m.settings_seed_color_terracotta(),
        amber: m.settings_seed_color_amber(),
        pine: m.settings_seed_color_pine(),
        teal: m.settings_seed_color_teal(),
        lapis: m.settings_seed_color_lapis(),
        aster: m.settings_seed_color_aster(),
        azalea: m.settings_seed_color_azalea(),
    };
    return (
        <SettingsRow label={m.settings_seed_color()} labelId={labelId}>
            <RadioGroup
                data-theme-motion
                data-theme-control="seed"
                aria-labelledby={labelId}
                value={seed}
                onValueChange={(hex) => crossfadeTheme(() => setSeedColor(hex as string))}
                className="flex flex-wrap gap-2.5"
            >
                {SEED_COLORS.map((color) => (
                    <Tooltip key={color.id}>
                        <TooltipTrigger
                            render={
                                <Radio.Root
                                    value={color.hex}
                                    aria-label={names[color.id]}
                                    style={{ backgroundColor: schemePrimary(color.hex, mode === "dark") }}
                                    className="size-6 cursor-pointer rounded-full outline-0 outline-solid outline-transparent outline-offset-0 transition-[background-color,outline-width,outline-offset,outline-color,scale] duration-200 ease-spring focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 active:scale-90 data-checked:outline-2 data-checked:outline-foreground data-checked:outline-offset-2 motion-reduce:transition-none"
                                />
                            }
                        />
                        <TooltipContent>{names[color.id]}</TooltipContent>
                    </Tooltip>
                ))}
            </RadioGroup>
        </SettingsRow>
    );
}

// The sidebars' material (lib/theme/window-material.ts), chosen as light/dark
// is and crossfading like the theme colour.
function WindowMaterialRow() {
    const m = useMessages();
    const labelId = useId();
    const material = useWindowMaterial();
    const items = [
        { value: "translucent", label: m.settings_window_material_translucent() },
        { value: "solid", label: m.settings_window_material_solid() },
    ];
    return (
        <SettingsRow label={m.settings_window_material()} labelId={labelId}>
            <div data-theme-motion data-theme-control="material" className="@lg:w-auto w-full">
                <Segmented
                    items={items}
                    value={material}
                    aria-labelledby={labelId}
                    onChange={(next) => crossfadeTheme(() => setWindowMaterial(next as WindowMaterial))}
                    className="grid @lg:inline-grid @lg:w-auto w-full"
                />
            </div>
        </SettingsRow>
    );
}
