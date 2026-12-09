import { useMessages } from "@/i18n";
import type { NamingPreviewWarning } from "./api";
import { parseDuration } from "./duration";
import type { FieldSpec } from "./types";

// Settings i18n resolvers.
//
// Design: each hook calls useMessages() (subscribing the component to locale
// changes) and returns a resolver backed by an EXPLICIT STATIC MAP. We never do
// m[dynamicKey]() — that breaks Paraglide tree-shaking and types — so every
// entry names a concrete m.cfg_* / m.settings_section_* function literally.
//
// Each resolver falls back to the raw field.key / section id when a key is
// absent, so an unknown backend field still renders (the backend no longer
// ships any human-readable text — all UI strings live here).
//
// Naming bridge: a dotted field.key like "pixiv.proxy" maps to m.cfg_pixiv_proxy
// (prefix "cfg_" + field.key.replaceAll(".", "_")); a section id like "download"
// maps to m.settings_section_download.

// Bridges a dotted field.key ("pixiv.proxy") to its message-key stem
// ("cfg_pixiv_proxy"), shared by useFieldText and useFieldHint.
const cfgMessageKey = (field: FieldSpec): string => `cfg_${field.key.replaceAll(".", "_")}`;

export function useFieldText(): (field: FieldSpec) => string {
    const m = useMessages();
    // Keyed by `cfg_` + field.key.replaceAll(".", "_"). Covers all 32 leaf
    // fields; anything else falls through to the raw field.key.
    const map: Record<string, () => string> = {
        cfg_app_language: () => m.cfg_app_language(),
        cfg_app_open_browser: () => m.cfg_app_open_browser(),
        cfg_app_update_enabled: () => m.cfg_app_update_enabled(),
        cfg_app_update_channel: () => m.cfg_app_update_channel(),
        cfg_server_host: () => m.cfg_server_host(),
        cfg_server_port: () => m.cfg_server_port(),
        cfg_server_port_fallback: () => m.cfg_server_port_fallback(),
        cfg_server_timeouts_read: () => m.cfg_server_timeouts_read(),
        cfg_server_timeouts_write: () => m.cfg_server_timeouts_write(),
        cfg_server_timeouts_shutdown: () => m.cfg_server_timeouts_shutdown(),
        cfg_log_level: () => m.cfg_log_level(),
        cfg_log_format: () => m.cfg_log_format(),
        cfg_log_file: () => m.cfg_log_file(),
        cfg_pixiv_proxy: () => m.cfg_pixiv_proxy(),
        cfg_pixiv_bypass_sni: () => m.cfg_pixiv_bypass_sni(),
        cfg_pixiv_state_file: () => m.cfg_pixiv_state_file(),
        cfg_download_output_dir: () => m.cfg_download_output_dir(),
        cfg_download_file_template: () => m.cfg_download_file_template(),
        cfg_download_file_group_template: () => m.cfg_download_file_group_template(),
        cfg_download_save_metadata: () => m.cfg_download_save_metadata(),
        cfg_download_max_concurrent: () => m.cfg_download_max_concurrent(),
        cfg_download_http_timeout: () => m.cfg_download_http_timeout(),
        cfg_download_retry_max: () => m.cfg_download_retry_max(),
        cfg_download_retry_initial_backoff: () => m.cfg_download_retry_initial_backoff(),
        cfg_download_referer: () => m.cfg_download_referer(),
        cfg_download_ugoira_format: () => m.cfg_download_ugoira_format(),
        cfg_download_store_file: () => m.cfg_download_store_file(),
        cfg_inbox_buffer_size: () => m.cfg_inbox_buffer_size(),
        cfg_inbox_progress_throttle: () => m.cfg_inbox_progress_throttle(),
        cfg_inbox_heartbeat: () => m.cfg_inbox_heartbeat(),
        cfg_image_upstream: () => m.cfg_image_upstream(),
        cfg_image_cache_max_size_mb: () => m.cfg_image_cache_max_size_mb(),
        cfg_search_sample_pages: () => m.cfg_search_sample_pages(),
        cfg_search_sample_concurrency: () => m.cfg_search_sample_concurrency(),
    };
    return (field: FieldSpec) => {
        const key = cfgMessageKey(field);
        return map[key]?.() ?? field.key;
    };
}

// useFieldHint resolves a field's one-line description, shown under its
// label. Only fields whose name alone doesn't say what they do have one;
// everything else returns undefined and the row shows just the label.
export function useFieldHint(): (field: FieldSpec) => string | undefined {
    const m = useMessages();
    const map: Record<string, () => string> = {
        cfg_app_update_channel: () => m.cfg_app_update_channel_hint(),
        cfg_pixiv_proxy: () => m.cfg_pixiv_proxy_hint(),
        cfg_search_sample_pages: () => m.cfg_search_sample_pages_hint(),
        cfg_search_sample_concurrency: () => m.cfg_search_sample_concurrency_hint(),
        cfg_download_output_dir: () => m.cfg_download_output_dir_hint(),
        cfg_download_file_template: () => m.cfg_download_file_template_hint(),
        cfg_download_file_group_template: () => m.cfg_download_file_group_template_hint(),
        cfg_download_save_metadata: () => m.cfg_download_save_metadata_hint(),
        cfg_download_http_timeout: () => m.cfg_download_http_timeout_hint(),
        cfg_download_retry_initial_backoff: () => m.cfg_download_retry_initial_backoff_hint(),
        cfg_download_ugoira_format: () => m.cfg_download_ugoira_format_hint(),
        cfg_image_upstream: () => m.cfg_image_upstream_hint(),
        cfg_image_cache_max_size_mb: () => m.cfg_image_cache_max_size_mb_hint(),
        cfg_server_host: () => m.cfg_server_host_hint(),
        cfg_inbox_buffer_size: () => m.cfg_inbox_buffer_size_hint(),
    };
    return (field: FieldSpec) => map[cfgMessageKey(field)]?.();
}

// useNamingFieldLabel resolves an "insert field" menu id (see NAMING_MENU in
// naming-tokens.ts) to its localized label, via the same explicit-static-map
// pattern as useFieldText. Falls back to the raw id if a label is absent.
export function useNamingFieldLabel(): (id: string) => string {
    const m = useMessages();
    const map: Record<string, () => string> = {
        id: () => m.settings_template_field_id(),
        title: () => m.settings_template_field_title(),
        title_trunc: () => m.settings_template_field_title_trunc(),
        type: () => m.settings_template_field_type(),
        author: () => m.settings_template_field_author(),
        authorid: () => m.settings_template_field_authorid(),
        posted: () => m.settings_template_field_posted(),
        today: () => m.settings_template_field_today(),
        page: () => m.settings_template_field_page(),
        ext: () => m.settings_template_field_ext(),
        home: () => m.settings_template_field_home(),
        root: () => m.settings_template_field_root(),
    };
    return (id: string) => map[id]?.() ?? id;
}

// useNamingLayoutLabel resolves a layout preset id (see layoutPresetsForField
// in naming-tokens.ts) to its localized label. Falls back to the raw id.
export function useNamingLayoutLabel(): (id: string) => string {
    const m = useMessages();
    const map: Record<string, () => string> = {
        folder: () => m.settings_template_layout_folder(),
        flat: () => m.settings_template_layout_flat(),
    };
    return (id: string) => map[id]?.() ?? id;
}

// useNamingWarningText resolves a naming-preview warning code (the OpenAPI
// NamingPreviewWarning enum) to localized text. Falls back to the raw code so
// a newer backend code still surfaces something.
export function useNamingWarningText(): (code: NamingPreviewWarning) => string {
    const m = useMessages();
    const map: Record<NamingPreviewWarning, () => string> = {
        pages_share_name: () => m.settings_template_warning_pages_share_name(),
    };
    return (code: NamingPreviewWarning) => map[code]?.() ?? code;
}

// Resolves a section id to its localized title. `about` resolves here too
// (to the About-card title) so the synthetic About nav entry goes through the
// same path as every real section — no per-section title carried on SectionSpec.
// Unknown ids fall back to the raw section id.
export function useSectionTitle(): (sectionId: string) => string {
    const m = useMessages();
    const map: Record<string, () => string> = {
        app: () => m.settings_section_app(),
        pixiv: () => m.settings_section_pixiv(),
        download: () => m.settings_section_download(),
        image: () => m.settings_section_image(),
        system: () => m.settings_section_system(),
        about: () => m.settings_about_title(),
        advanced: () => m.settings_section_advanced(),
    };
    return (sectionId: string) => map[sectionId]?.() ?? sectionId;
}

// Resolves an Advanced-section group (a category id) to its caption. The
// about-category fields are the update settings, so that group reads "Updates"
// rather than repeating the About section's title.
export function useAdvancedGroupTitle(): (category: string) => string {
    const m = useMessages();
    const sectionTitle = useSectionTitle();
    return (category: string) => (category === "about" ? m.settings_group_update() : sectionTitle(category));
}

// Static display names for technical enum values. Product and format names
// read the same in every language, so they aren't messages.
const ENUM_NAMES: Record<string, Record<string, string>> = {
    "app.language": { en: "English", "zh-CN": "简体中文", "zh-TW": "繁體中文", ja: "日本語" },
    "download.ugoira.format": { webp: "WebP", gif: "GIF" },
    "log.level": { debug: "Debug", info: "Info", warn: "Warn", error: "Error" },
    "log.format": { text: "Text", json: "JSON" },
};

// A cache size in MB as people read it: whole gigabytes in GB, else MB.
function cacheSizeLabel(mb: number, unlimited: string): string {
    if (mb === 0) return unlimited;
    return mb >= 1024 && mb % 1024 === 0 ? `${mb / 1024} GB` : `${mb} MB`;
}

// useFieldEnumLabel renders a select value's label. Language endonyms aren't
// localized (picking the language you read should never depend on the current
// UI language); only the values that are words ("auto", the update channels,
// ugoira "none") are messages. search.sample.pages is read as the works it
// loads per page (each upstream page holds 30), the cache limit as a size
// (0 = unlimited), and durations in words ("1m" → "1 min"). Anything else
// passes through.
export function useFieldEnumLabel(): (field: FieldSpec, value: string) => string {
    const m = useMessages();
    const words: Record<string, Record<string, () => string>> = {
        "app.language": { auto: () => m.cfg_app_language_auto() },
        "app.update.channel": {
            stable: () => m.cfg_app_update_channel_stable(),
            beta: () => m.cfg_app_update_channel_beta(),
            alpha: () => m.cfg_app_update_channel_alpha(),
        },
        "download.ugoira.format": { none: () => m.cfg_download_ugoira_format_none() },
    };
    return (field, value) => {
        if (field.isDuration) {
            const ms = parseDuration(value);
            if (ms === null) return value;
            if (ms < 1000) return m.settings_duration_ms({ n: ms });
            if (ms % 60_000 === 0) return m.settings_duration_min({ n: ms / 60_000 });
            return m.settings_duration_s({ n: ms / 1000 });
        }
        if (field.key === "search.sample.pages") return String(Number(value) * 30);
        if (field.key === "image.cache.max_size_mb") return cacheSizeLabel(Number(value), m.common_unlimited());
        return words[field.key]?.[value]?.() ?? ENUM_NAMES[field.key]?.[value] ?? value;
    };
}
