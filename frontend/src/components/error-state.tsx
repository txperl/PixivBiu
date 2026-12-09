import EmptyState from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { useMessages } from "@/i18n";
import { type ApiError, useApiErrorMessage } from "@/lib/api";
import { AlertIcon } from "@/lib/icons";

type ErrorStateProps = {
    error: ApiError;
    // Omit when retrying can't help (e.g. an invalid URL).
    onRetry?: () => void;
    className?: string;
};

// A failed load, in the same place and shape as an empty list.
function ErrorState({ error, onRetry, className }: ErrorStateProps) {
    const m = useMessages();
    const resolve = useApiErrorMessage();
    const fields = error.fields ? Object.entries(error.fields).filter(([key]) => key !== "_") : [];
    return (
        <EmptyState
            icon={AlertIcon}
            title={m.common_load_failed()}
            hint={
                <>
                    {resolve(error)}
                    {fields.map(([key, value]) => (
                        <span key={key} className="block">
                            <span className="font-mono">{key}</span>: {value}
                        </span>
                    ))}
                    {error.request_id && (
                        <span className="block font-mono text-[11px] text-muted-foreground/70">{error.request_id}</span>
                    )}
                </>
            }
            action={
                onRetry && (
                    <Button variant="outline" size="sm" onClick={onRetry}>
                        {m.common_retry()}
                    </Button>
                )
            }
            className={className}
        />
    );
}

export default ErrorState;
