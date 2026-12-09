import type { ReactNode } from "react";

type PageHeaderProps = {
    title: string;
    // Sits on the title's baseline (a date picker, a count).
    children?: ReactNode;
    // Page-level controls, pinned to the trailing edge.
    actions?: ReactNode;
};

// The large title every top-level page opens with. It scrolls away with the
// page; anything that must stay reachable floats on its own instead.
function PageHeader({ title, children, actions }: PageHeaderProps) {
    return (
        <header className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <h1 className="font-semibold text-5xl text-foreground">{title}</h1>
            {children}
            {actions && <div className="ml-auto flex items-center gap-3 self-center">{actions}</div>}
        </header>
    );
}

export default PageHeader;
