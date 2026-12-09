import { HugeiconsIcon } from "@hugeicons/react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import ConfirmPopover from "@/components/confirm-popover";
import PageColumns from "@/components/page-columns";
import PageHeader from "@/components/page-header";
import LeapyOverlay from "@/components/series-leapy/leapy-overlay";
import { Sheet, SheetEmpty } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
    isFieldVisible,
    NamingValuesProvider,
    restartConfig,
    SECTION_ICONS,
    type SectionSpec,
    useConfig,
    useConfigForm,
    useScrollSpy,
} from "@/features/settings";
import { useMessages } from "@/i18n";
import { useApiErrorMessage } from "@/lib/api";
import { AlertIcon } from "@/lib/icons";
import { APP_SCROLLER_SELECTOR } from "@/lib/scroll";
import { useDelayedFlag } from "@/lib/use-delayed-flag";
import { SettingsSaveBar } from "./components/save-bar";
import { ABOUT_ID, SettingsAbout } from "./components/settings-about";
import { SettingsNav } from "./components/settings-nav";
import { SettingsSection } from "./components/settings-section";

function SettingsPage() {
    const m = useMessages();
    const resolveApiError = useApiErrorMessage();
    const { loadState, sections, view, setView, awaitRestart, schemaMismatch } = useConfig();
    const form = useConfigForm({ view, sections, onView: setView });
    // Defer the loading text so a fast config fetch (localhost) never flashes it.
    const showLoading = useDelayedFlag(loadState.status === "loading");

    const rootRef = useRef<HTMLDivElement>(null);
    const scrollerRef = useRef<HTMLElement | null>(null);
    // The scroll container is the layout's ScrollArea viewport ([data-app-scroller]), not <main> or the window.
    useLayoutEffect(() => {
        scrollerRef.current = rootRef.current?.closest<HTMLElement>(APP_SCROLLER_SELECTOR) ?? null;
    }, []);

    const [showAdvanced, setShowAdvanced] = useState(false);

    // Sections with nothing to show under the current toggle are dropped
    // entirely (e.g. the all-advanced "system" section when advanced is off),
    // so the nav, scroll-spy, and content stay in sync and free of empty cards.
    // The `about` category is excluded here: its fields (the update settings)
    // render inside the custom About card, which is always shown regardless of
    // the advanced toggle, so it must not also appear as a normal section.
    const visibleSections = useMemo(
        () => sections.filter((s) => s.category !== ABOUT_ID && s.fields.some((f) => isFieldVisible(f, showAdvanced))),
        [sections, showAdvanced],
    );

    // The update settings carry category `about`, so the form owns them
    // (values/dirty/overridden/reset). The About card renders them itself.
    const aboutFields = useMemo(() => sections.find((s) => s.category === ABOUT_ID)?.fields ?? [], [sections]);

    // The About card is a synthetic section pinned first in the nav/scroll-spy.
    const navSections = useMemo<SectionSpec[]>(
        () => [{ category: ABOUT_ID, icon: SECTION_ICONS.about, fields: [] }, ...visibleSections],
        [visibleSections],
    );

    const sectionIds = useMemo(() => navSections.map((s) => s.category), [navSections]);
    const { activeId, scrollTo } = useScrollSpy(scrollerRef, sectionIds);
    const currentActive = activeId ?? navSections[0]?.category;

    const pendingKeys = view?.pending_restart ?? [];
    const pendingSet = useMemo(() => new Set(pendingKeys), [pendingKeys]);
    const hasOverrides = form.overriddenKeys.size > 0;

    const [restarting, setRestarting] = useState(false);
    const onRestart = useCallback(async () => {
        const keys = view?.pending_restart ?? [];
        setRestarting(true);
        const { error } = await restartConfig();
        if (error) {
            setRestarting(false);
            return;
        }
        // The 202 is in, so the confirm popover closes immediately; the overlay
        // covers the drain/reconnect while we poll in the background and drop it
        // once the new process answers. server.host/port are internal now, so a
        // restart never moves the backend to a different origin.
        void awaitRestart(keys).finally(() => setRestarting(false));
    }, [view, awaitRestart]);

    const loaded = loadState.status === "success" && view;

    return (
        <div ref={rootRef} data-app-controls="" className="relative flex flex-col gap-4 px-7 pt-7 pb-7">
            <PageHeader
                title={m.settings_title()}
                actions={
                    loaded && (
                        <>
                            {hasOverrides && (
                                <ConfirmPopover
                                    trigger={
                                        <Button variant="ghost" size="sm">
                                            {m.settings_reset_all()}
                                        </Button>
                                    }
                                    body={m.settings_reset_all_body()}
                                    confirmLabel={m.settings_reset_all()}
                                    danger
                                    align="end"
                                    onConfirm={form.resetAll}
                                />
                            )}
                            <div className="flex items-center gap-2 text-muted-foreground text-sm">
                                <span>{m.settings_advanced_label()}</span>
                                <Switch
                                    checked={showAdvanced}
                                    aria-label={m.settings_advanced_aria()}
                                    onCheckedChange={(c) => setShowAdvanced(c)}
                                />
                            </div>
                        </>
                    )
                }
            />

            {loadState.status === "loading" && showLoading && (
                <div className="py-24 text-center text-muted-foreground text-sm">{m.settings_loading()}</div>
            )}

            {loadState.status === "error" && (
                <Sheet>
                    <SheetEmpty
                        icon={AlertIcon}
                        title={m.settings_load_error({ message: resolveApiError(loadState.error) })}
                    />
                </Sheet>
            )}

            {loaded && (
                <>
                    {schemaMismatch && (
                        <div className="flex items-center gap-2 rounded-2xl bg-accent px-sheet py-3 text-accent-foreground text-sm">
                            <HugeiconsIcon icon={AlertIcon} size={18} />
                            {m.settings_schema_mismatch()}
                        </div>
                    )}

                    <PageColumns
                        nav={<SettingsNav sections={navSections} activeId={currentActive} onSelect={scrollTo} />}
                    >
                        <NamingValuesProvider values={form.values}>
                            <div className="min-w-0 space-y-4">
                                <SettingsAbout
                                    fields={aboutFields}
                                    values={form.values}
                                    fieldErrors={form.fieldErrors}
                                    sources={view.sources}
                                    overriddenKeys={form.overriddenKeys}
                                    pendingRestart={pendingSet}
                                    busyKeys={form.busyKeys}
                                    showAdvanced={showAdvanced}
                                    onChange={form.setValue}
                                    onResetField={form.resetField}
                                />
                                {visibleSections.map((section) => (
                                    <SettingsSection
                                        key={section.category}
                                        section={section}
                                        values={form.values}
                                        fieldErrors={form.fieldErrors}
                                        sources={view.sources}
                                        overriddenKeys={form.overriddenKeys}
                                        pendingRestart={pendingSet}
                                        busyKeys={form.busyKeys}
                                        showAdvanced={showAdvanced}
                                        onChange={form.setValue}
                                        onResetField={form.resetField}
                                        onResetSection={form.resetSection}
                                    />
                                ))}
                            </div>
                        </NamingValuesProvider>
                    </PageColumns>

                    <SettingsSaveBar
                        dirtyCount={form.dirtyKeys.length}
                        saving={form.saving}
                        error={form.generalError}
                        onSave={form.save}
                        onDiscard={form.discard}
                        pendingKeys={pendingKeys}
                        restarting={restarting}
                        onRestart={onRestart}
                    />
                </>
            )}

            {restarting && <LeapyOverlay label={m.settings_restart_overlay()} />}
        </div>
    );
}

export default SettingsPage;
