import type { ReactNode } from "react";

type PageColumnsProps = {
    // The page's own choices, as Pills: sections to jump to, or filters.
    nav: ReactNode;
    children: ReactNode;
};

// A page body with its choices in a side column that stays in view (top-6
// matches the settings scroll offset). When the page is too narrow for two
// columns, the choices become a row above the content.
// The extra top margin sets the body as far below the page title as the two
// columns are apart, so the title doesn't crowd the first choice.
function PageColumns({ nav, children }: PageColumnsProps) {
    return (
        <div className="@container mt-4">
            <div className="grid @3xl:grid-cols-[176px_minmax(0,1fr)] grid-cols-1 gap-x-6 gap-y-4">
                <nav className="@3xl:sticky @3xl:top-6 flex @3xl:flex-col flex-wrap gap-1 self-start @3xl:[&>*]:w-full">
                    {nav}
                </nav>
                <div className="min-w-0">{children}</div>
            </div>
        </div>
    );
}

export default PageColumns;
