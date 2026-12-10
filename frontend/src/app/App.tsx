import { RouterProvider } from "react-router/dom";
import WindowLayout from "@/app/layouts/window-layout";
import { AppProviders } from "@/app/providers";
import { router } from "@/app/router";

function App() {
    return (
        <AppProviders>
            <WindowLayout>
                <RouterProvider router={router} />
            </WindowLayout>
        </AppProviders>
    );
}

export default App;
