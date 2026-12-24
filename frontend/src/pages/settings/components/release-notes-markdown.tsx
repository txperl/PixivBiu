import { Children, type ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import type { UpdateStatus } from "@/features/system/api";
import { useLocale, useMessages } from "@/i18n";
import { localizedNotes, noteGroup } from "./release-notes";

// Core and desktop notes are Markdown in the format of scripts/release-notes.mjs;
// desktop releases published before embedded notes fell back to the GitHub
// feed's HTML. Parse raw HTML before sanitizing it, then render through the
// same components. The project ships no @tailwindcss/typography plugin, so each
// element is mapped here.
//
// Every release is a section under its version; inside it, headings label the
// New / Improved / Fixed groups, localized here when the notes are in English.
// The content itself reads at full contrast; only structure is muted.
function GroupHeading({ children }: { children?: ReactNode }) {
    const m = useMessages();
    const text = Children.toArray(children)
        .filter((child) => typeof child === "string")
        .join("");
    const group = noteGroup(text);
    // A legacy "Highlights" title is redundant: the lead paragraph says so by position.
    if (group === "highlights") return null;
    const labels = {
        new: m.settings_about_notes_new(),
        improved: m.settings_about_notes_improved(),
        fixed: m.settings_about_notes_fixed(),
    };
    return <p className="mt-4 mb-1 font-medium text-muted-foreground text-xs">{group ? labels[group] : children}</p>;
}

// Hoisted so the plugin list keeps a stable identity across renders.
const releaseNotesPlugins = [remarkGfm];
const releaseNotesHtmlPlugins = [rehypeRaw, rehypeSanitize];

const releaseNotesComponents: Components = {
    h1: GroupHeading,
    h2: GroupHeading,
    h3: GroupHeading,
    h4: GroupHeading,
    p: ({ children }) => <p className="my-2 leading-6">{children}</p>,
    ul: ({ children }) => <ul className="my-1 list-disc space-y-1 pl-4 marker:text-muted-foreground/50">{children}</ul>,
    ol: ({ children }) => (
        <ol className="my-1 list-decimal space-y-1 pl-4 marker:text-muted-foreground/50">{children}</ol>
    ),
    li: ({ children }) => <li className="pl-0.5 leading-6">{children}</li>,
    a: ({ href, children }) => (
        <a href={href} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">
            {children}
        </a>
    ),
    code: ({ children }) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">{children}</code>,
    strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
    blockquote: ({ children }) => <blockquote className="my-2 border-border border-l-2 pl-3">{children}</blockquote>,
    table: ({ children }) => (
        <div className="my-2 overflow-x-auto">
            <table className="w-full border-collapse text-xs">{children}</table>
        </div>
    ),
    th: ({ children }) => <th className="border border-border px-2 py-1 text-left font-semibold">{children}</th>,
    td: ({ children }) => <td className="border border-border px-2 py-1 align-top">{children}</td>,
    hr: () => <hr className="my-2 border-border/60" />,
};

// Loaded on demand by ReleaseNotesDialog: the Markdown/HTML pipeline is a
// large share of the bundle and only this dialog uses it.
export default function ReleaseNotesMarkdown({ notes }: { notes: NonNullable<UpdateStatus["release_notes"]> }) {
    const { locale } = useLocale();
    return (
        <div className="text-foreground/90">
            {notes.map((release) => {
                const { locale: lang, text } = localizedNotes(release.notes, locale);
                return (
                    <section
                        key={release.version}
                        className="mt-6 border-border/60 border-t pt-5 first:mt-0 first:border-t-0 first:pt-0"
                    >
                        <h3 className="mb-2 font-medium font-mono text-foreground text-sm">{release.version}</h3>
                        <div lang={lang}>
                            <Markdown
                                remarkPlugins={releaseNotesPlugins}
                                rehypePlugins={releaseNotesHtmlPlugins}
                                components={releaseNotesComponents}
                            >
                                {text}
                            </Markdown>
                        </div>
                    </section>
                );
            })}
        </div>
    );
}
