import { createContext, type ReactNode, useContext } from "react";
import { type NavigateFunction, useNavigate } from "react-router";

const AppNavigateContext = createContext<NavigateFunction | null>(null);

// Hands pages the data router's navigate function, captured at RootLayout. Inside a
// kept-alive page (rendered through useRoutes with the instance's own location)
// react-router's useNavigate and <Link> read the current location, so anything that
// uses them re-renders on every URL change of that page. At the data-route level the
// function is stable, so per-card links can navigate without that subscription.
export function AppNavigateProvider({ children }: { children: ReactNode }) {
    const navigate = useNavigate();
    return <AppNavigateContext value={navigate}>{children}</AppNavigateContext>;
}

export function useAppNavigate(): NavigateFunction {
    const navigate = useContext(AppNavigateContext);
    if (!navigate) throw new Error("useAppNavigate must be used within AppNavigateProvider");
    return navigate;
}
