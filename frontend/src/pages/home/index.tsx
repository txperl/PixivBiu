import { useCallback, useState } from "react";
import { ColorModeToggle } from "@/components/color-mode-toggle";
import Page from "@/components/page";
import RecentDownloads from "@/features/downloads/components/recent-downloads";
import SearchBar from "@/features/search/components/search-bar";
import FollowedAuthors from "@/features/users/components/followed-authors";
import HomeIllustTabs, { type TabId } from "./components/illust-tabs";
import { useGreeting } from "./use-greeting";

function Home() {
    const greeting = useGreeting();
    const [activeTab, setActiveTab] = useState<TabId>("for-you");

    const handleViewFollow = useCallback(() => {
        setActiveTab("follow");
    }, []);

    return (
        <Page className="gap-6">
            <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                    <SearchBar />
                </div>
                <div className="pt-1">
                    <ColorModeToggle />
                </div>
            </div>
            <h1 className="m-0 font-normal text-3xl text-foreground leading-tight">{greeting}</h1>
            <section className="grid grid-cols-[1.3fr_1fr] items-start gap-4">
                <RecentDownloads />
                <FollowedAuthors onView={handleViewFollow} />
            </section>
            <HomeIllustTabs activeTab={activeTab} onActiveTabChange={setActiveTab} />
        </Page>
    );
}

export default Home;
