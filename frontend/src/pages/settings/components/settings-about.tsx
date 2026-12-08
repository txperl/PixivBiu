import { GithubIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { type ReactNode, useState } from "react";
import LeapyOverlay from "@/components/series-leapy/leapy-overlay";
import { Sheet, SheetHead } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import { type FieldSpec, SCROLL_OFFSET, SECTION_ICONS } from "@/features/settings";
import { type UpdateApiError, useUpdate } from "@/features/system";
import { DesktopUpdateFeedback, UpdateActions } from "@/features/system/update-actions";
import { useLocale, useMessages } from "@/i18n";
import { useApiErrorMessage } from "@/lib/api";
import { formatRelativeTime } from "@/lib/format";
import { ArrowRightIcon } from "@/lib/icons";
import { ReleaseNotesDialog } from "./release-notes-dialog";
import { type FieldRowProps, SettingsFieldList } from "./settings-field-list";

// Section id for the About card; shared with the settings page so the nav and
// scroll-spy (which key off data-section-id) treat it like a real section.
export const ABOUT_ID = "about";

interface SettingsAboutProps extends FieldRowProps {
    // The `about`-category schema fields (the update settings). They live in the
    // form like any other field; the About card renders them here instead of as
    // a normal section, gated by the advanced toggle.
    fields: FieldSpec[];
}

// SettingsAbout is a custom (non-schema) settings card: it shows the running
// version + build info and drives the shared update flow. It participates
// in the settings nav / scroll-spy via the shared data-section-id contract.
export function SettingsAbout({
    fields,
    values,
    fieldErrors,
    sources,
    overriddenKeys,
    pendingRestart,
    busyKeys,
    showAdvanced,
    onChange,
    onResetField,
}: SettingsAboutProps) {
    const m = useMessages();
    const { locale } = useLocale();
    const resolveApiError = useApiErrorMessage();
    const {
        status,
        systemVersion,
        loading,
        checking,
        applying,
        actionPending,
        desktopUpdate,
        twoPhaseUpdates,
        updateAvailable,
        checkNow,
        apply,
    } = useUpdate();
    const [checkFailed, setCheckFailed] = useState(false);
    const [applyError, setApplyError] = useState<UpdateApiError | null>(null);

    const isDev = status?.is_dev ?? false;
    const currentVersion = twoPhaseUpdates
        ? (desktopUpdate?.currentVersion ?? "—")
        : (status?.current_version ?? systemVersion?.version ?? "—");
    const latest = status?.latest_version ?? "";
    const lastChecked = status?.last_checked;
    const released = formatRelativeTime(status?.published_at, locale);
    const checkedAgo = formatRelativeTime(lastChecked, locale);

    const onCheck = async () => {
        setCheckFailed(false);
        const err = await checkNow();
        setCheckFailed(!!err);
    };
    const onApply = async () => {
        setApplyError(null);
        const err = await apply();
        if (err) setApplyError(err);
    };

    // One line under the version says where it stands; the action beside it is
    // the single thing to do about it. Precomputed to avoid nested ternaries.
    let statusLine: ReactNode = null;
    if (loading) {
        // Nothing to say until the first status arrives.
    } else if (isDev) statusLine = m.settings_about_dev_build();
    else if (checkFailed && !twoPhaseUpdates) statusLine = m.settings_about_check_failed();
    else if (updateAvailable) statusLine = released && m.settings_about_released({ time: released });
    else if (!lastChecked) statusLine = m.settings_about_never_checked();
    else statusLine = `${m.settings_about_up_to_date()} · ${m.settings_about_last_checked({ time: checkedAgo ?? "" })}`;

    let actions: ReactNode;
    if (updateAvailable) {
        actions = (
            <>
                <UpdateActions onApply={onApply} />
                {status?.release_notes ? (
                    <ReleaseNotesDialog
                        version={latest}
                        notes={status.release_notes}
                        releaseUrl={status.release_url ?? undefined}
                        applying={applying}
                        onApply={onApply}
                    />
                ) : (
                    status?.release_url && (
                        <Button
                            variant="outline"
                            size="sm"
                            nativeButton={false}
                            render={
                                <a href={status.release_url} target="_blank" rel="noreferrer">
                                    {m.settings_about_whats_new()}
                                </a>
                            }
                        />
                    )
                )}
            </>
        );
    } else {
        actions = (
            <Button
                variant="outline"
                size="sm"
                onClick={onCheck}
                disabled={
                    checking ||
                    applying ||
                    actionPending ||
                    desktopUpdate?.state === "downloading" ||
                    desktopUpdate?.installRecoveryRequired
                }
            >
                {checking ? m.settings_about_checking() : m.settings_about_check_now()}
            </Button>
        );
    }

    return (
        <section id={`section-${ABOUT_ID}`} data-section-id={ABOUT_ID} style={{ scrollMarginTop: SCROLL_OFFSET }}>
            <Sheet>
                <SheetHead icon={SECTION_ICONS.about} title={m.settings_about_title()} />

                {/* What you run, where it stands, and what to do about it. An
                    offered update extends the version itself: 1.0.0 → 1.1.0. */}
                <div className="px-[18px] py-4">
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
                        <div className="flex min-w-0 flex-col gap-0.5">
                            <p className="m-0 flex flex-wrap items-center gap-x-1.5 font-medium text-foreground text-sm">
                                {/* Product name is brand copy, intentionally not i18n'd. The
                                    desktop app names itself so its version reads apart from
                                    the bundled core's (listed below). */}
                                {twoPhaseUpdates ? "PixivBiu Desktop" : "PixivBiu"}
                                <span className="font-mono">{currentVersion}</span>
                                {updateAvailable && latest && (
                                    <>
                                        <HugeiconsIcon
                                            icon={ArrowRightIcon}
                                            size={14}
                                            strokeWidth={2}
                                            className="text-muted-foreground"
                                            aria-hidden
                                        />
                                        <span className="font-mono text-primary">{latest}</span>
                                    </>
                                )}
                            </p>
                            {statusLine && <p className="m-0 text-muted-foreground text-xs">{statusLine}</p>}
                        </div>
                        <div className="flex items-center gap-2">{actions}</div>
                    </div>
                    {!twoPhaseUpdates && applyError && (
                        <p className="m-0 mt-3 text-destructive text-xs">{resolveApiError(applyError)}</p>
                    )}
                    <DesktopUpdateFeedback className="not-empty:mt-3" />
                </div>

                {/* Update settings (enabled / channel) — advanced tier, so they
                    only surface with the advanced toggle on. They render with the
                    same field rows as any other section. */}
                <SettingsFieldList
                    fields={fields}
                    className="border-muted/40 border-t"
                    values={values}
                    fieldErrors={fieldErrors}
                    sources={sources}
                    overriddenKeys={overriddenKeys}
                    pendingRestart={pendingRestart}
                    busyKeys={busyKeys}
                    showAdvanced={showAdvanced}
                    onChange={onChange}
                    onResetField={onResetField}
                />

                {/* Build details and credits, built like the row above: facts on
                    the left (label over value), links pinned to the right edge
                    under the action. Wraps into a stack when the card is narrow. */}
                <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4 border-muted/40 border-t px-[18px] py-4 text-muted-foreground text-xs">
                    {systemVersion && (
                        <dl className="m-0 flex flex-wrap gap-x-10 gap-y-3">
                            {twoPhaseUpdates && (
                                <div className="flex flex-col gap-1">
                                    <dt>{m.settings_about_core_version()}</dt>
                                    <dd className="m-0 font-mono text-foreground/80">{systemVersion.version}</dd>
                                </div>
                            )}
                            <div className="flex flex-col gap-1">
                                <dt>{m.settings_about_runtime_label()}</dt>
                                <dd className="m-0 font-mono text-foreground/80">
                                    {systemVersion.go_version} · {systemVersion.os}/{systemVersion.arch}
                                </dd>
                            </div>
                        </dl>
                    )}
                    <p className="m-0 flex flex-wrap items-center gap-x-1.5">
                        <a
                            href="https://github.com/txperl/PixivBiu"
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 underline-offset-4 hover:text-foreground hover:underline"
                        >
                            <HugeiconsIcon icon={GithubIcon} size={12} strokeWidth={2} />
                            {m.settings_about_open_source()}
                        </a>
                        <span aria-hidden>·</span>
                        {/* Authorship line is brand copy, intentionally not i18n'd. */}
                        <span>
                            Created by{" "}
                            <a
                                href="https://github.com/txperl"
                                target="_blank"
                                rel="noreferrer"
                                className="underline-offset-4 hover:text-foreground hover:underline"
                            >
                                Trii Hsia
                            </a>{" "}
                            with ❤️
                        </span>
                    </p>
                </div>
            </Sheet>
            {!twoPhaseUpdates && applying && <LeapyOverlay label={m.settings_about_updating()} />}
        </section>
    );
}
