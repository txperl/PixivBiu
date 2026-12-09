import { useParams } from "react-router";
import Page from "@/components/page";
import SearchBar from "@/features/search/components/search-bar";
import SearchDiscovery from "@/features/search/components/search-discovery";
import SearchResults from "./results";

function SearchPage() {
    const { keyword: rawKeyword } = useParams<{ keyword?: string }>();
    const keyword = rawKeyword ?? "";

    return (
        <Page>
            <SearchBar defaultValue={keyword} autoFocus={!keyword} />
            {keyword ? <SearchResults keyword={keyword} /> : <SearchDiscovery />}
        </Page>
    );
}

export default SearchPage;
