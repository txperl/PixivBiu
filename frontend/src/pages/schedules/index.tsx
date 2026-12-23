import { useState } from "react";
import Page from "@/components/page";
import PageHeader from "@/components/page-header";
import { Sheet, SheetEmpty } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import CreateSchedule, { type CreateState, openFrom } from "@/features/schedules/components/create-schedule";
import ScheduleList from "@/features/schedules/components/schedule-list";
import SourceTiles from "@/features/schedules/components/source-tiles";
import { useSchedules } from "@/features/schedules/use-schedules";
import { useMessages } from "@/i18n";
import { AlertIcon } from "@/lib/icons";
import { usePageRefresh } from "@/lib/page-refresh";

function SchedulesPage() {
    const m = useMessages();
    const { data: schedules, isError, refetch } = useSchedules();
    usePageRefresh(() => void refetch());
    const [create, setCreate] = useState<CreateState>({ open: false });

    // Local data: it arrives before a loading state would be worth showing.
    let content: React.ReactNode = null;
    if (schedules) {
        content = (
            <ScheduleList
                schedules={schedules}
                empty={
                    <Sheet className="flex flex-col items-center gap-4 px-sheet pt-14 pb-8">
                        <h2 className="m-0 text-balance text-center font-semibold text-foreground text-lg">
                            {m.schedules_empty()}
                        </h2>
                        <div className="w-full max-w-4xl">
                            <SourceTiles
                                large
                                active={create.open ? create.from?.type : undefined}
                                onPick={(type, tile) => setCreate(openFrom(type, tile))}
                            />
                        </div>
                    </Sheet>
                }
            />
        );
    } else if (isError) {
        content = (
            <Sheet>
                <SheetEmpty
                    icon={AlertIcon}
                    title={m.common_load_failed()}
                    action={
                        <Button variant="outline" size="sm" onClick={() => void refetch()}>
                            {m.common_retry()}
                        </Button>
                    }
                />
            </Sheet>
        );
    }

    return (
        <Page data-app-controls="">
            <PageHeader
                title={m.schedules_title()}
                actions={<CreateSchedule state={create} onStateChange={setCreate} />}
            />
            <div className="mt-4">{content}</div>
        </Page>
    );
}

export default SchedulesPage;
