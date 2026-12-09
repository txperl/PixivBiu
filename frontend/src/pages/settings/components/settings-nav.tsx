import { HugeiconsIcon } from "@hugeicons/react";
import Pill from "@/components/pill";
import { type SectionSpec, useSectionTitle } from "@/features/settings";

interface SettingsNavProps {
    sections: SectionSpec[];
    activeId: string | undefined;
    onSelect: (category: string) => void;
}

export function SettingsNav({ sections, activeId, onSelect }: SettingsNavProps) {
    const sectionTitle = useSectionTitle();
    return sections.map((section) => (
        <Pill key={section.category} active={section.category === activeId} onClick={() => onSelect(section.category)}>
            <HugeiconsIcon icon={section.icon} size={18} strokeWidth={1.5} />
            {sectionTitle(section.category)}
        </Pill>
    ));
}
