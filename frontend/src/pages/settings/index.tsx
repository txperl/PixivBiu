import { HugeiconsIcon } from "@hugeicons/react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import Page from "@/components/page";
import PageColumns from "@/components/page-columns";
import PageHeader from "@/components/page-header";
import LeapyOverlay from "@/components/series-leapy/leapy-overlay";
import { Sheet, SheetEmpty } from "@/components/sheet";
import {
    ABOUT_SECTION,
    ADVANCED_SECTION,
    NamingValuesProvider,
    restartConfig,
    SECTION_ICONS,
    type SectionSpec,
    splitSections,
    useConfig,
    useConfigForm,
    useScrollSpy,
    useSectionTitle,
} from "@/features/settings";
import { useMessages } from "@/i18n";
import { useApiErrorMessage } from "@/lib/api";
import { AlertIcon } from "@/lib/icons";
import { APP_SCROLLER_SELECTOR } from "@/lib/scroll";
import { useDelayedFlag } from "@/lib/use-delayed-flag";
import { AppearanceSettings } from "./components/appearance-settings";
import { KeepRunningSetting } from "./components/keep-running-setting";
import { SettingsRestartBar } from "./components/restart-bar";
import { SettingsAbout } from "./components/settings-about";
import { SettingsAdvanced } from "./components/settings-advanced";
import { SettingsFieldList } from "./components/settings-field-list";
import { SettingsNav } from "./components/settings-nav";
import { SettingsSection } from "./components/settings-section";

function SettingsPage() {
    const m = useMessages();
    const sectionTitle = useSectionTitle();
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

    // Everyday fields stay in their sections; every advanced one goes to the
    // Advanced section. About is pinned first and Advanced last, so the nav,
    // scroll-spy and content follow one list.
    const { primary, advanced } = useMemo(() => splitSections(sections), [sections]);
    const navSections = useMemo<SectionSpec[]>(
        () => [
            { category: ABOUT_SECTION, icon: SECTION_ICONS[ABOUT_SECTION], fields: [] },
            ...primary,
            ...(advanced.length > 0
                ? [{ category: ADVANCED_SECTION, icon: SECTION_ICONS[ADVANCED_SECTION], fields: [] }]
                : []),
        ],
        [primary, advanced],
    );

    const sectionIds = useMemo(() => navSections.map((s) => s.category), [navSections]);
    const { activeId, scrollTo } = useScrollSpy(scrollerRef, sectionIds);
    const currentActive = activeId ?? navSections[0]?.category;

    const pendingKeys = view?.pending_restart ?? [];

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
    const rowProps = {
        values: form.values,
        fieldErrors: form.fieldErrors,
        sources: view?.sources ?? {},
        overriddenKeys: form.overriddenKeys,
        busyKeys: form.busyKeys,
        onChange: form.setDraft,
        onCommit: form.commit,
        onRevert: form.revert,
        onResetField: form.resetField,
    };

    return (
        <Page ref={rootRef} data-app-controls="">
            <PageHeader title={m.settings_title()} />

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
                            <div className="min-w-0 space-y-8">
                                <SettingsSection id={ABOUT_SECTION} title={sectionTitle(ABOUT_SECTION)}>
                                    <SettingsAbout />
                                </SettingsSection>
                                {primary.map((section) => (
                                    <SettingsSection
                                        key={section.category}
                                        id={section.category}
                                        title={sectionTitle(section.category)}
                                    >
                                        {/* General: language and the look first, then how the app
                                            starts and stops. */}
                                        <SettingsFieldList
                                            fields={section.fields}
                                            after={
                                                section.category === "app"
                                                    ? { "app.language": <AppearanceSettings /> }
                                                    : undefined
                                            }
                                            {...rowProps}
                                        >
                                            {section.category === "app" && window.pixivbiu?.platform.supportsTray && (
                                                <KeepRunningSetting />
                                            )}
                                        </SettingsFieldList>
                                    </SettingsSection>
                                ))}
                                {advanced.length > 0 && (
                                    <SettingsSection id={ADVANCED_SECTION} title={sectionTitle(ADVANCED_SECTION)}>
                                        <SettingsAdvanced
                                            groups={advanced}
                                            hasOverrides={form.overriddenKeys.size > 0}
                                            onResetAll={form.resetAll}
                                            {...rowProps}
                                        />
                                    </SettingsSection>
                                )}
                            </div>
                        </NamingValuesProvider>
                    </PageColumns>

                    <SettingsRestartBar
                        error={form.generalError}
                        pendingKeys={pendingKeys}
                        restarting={restarting}
                        onRestart={onRestart}
                    />
                </>
            )}

            {restarting && <LeapyOverlay label={m.settings_restart_overlay()} />}
        </Page>
    );
}

export default SettingsPage;
