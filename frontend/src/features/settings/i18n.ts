import { useMessages } from "@/i18n";
import type { NamingPreviewWarning } from "./api";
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

// useFieldHint resolves the optional one-line help text shown beneath a
// field's control (e.g. "auto follows your system language"). Same explicit-
// static-map pattern as useFieldText; returns undefined when a field has no
// hint, so the row simply omits the help line.
export function useFieldHint(): (field: FieldSpec) => string | undefined {
    const m = useMessages();
    const map: Record<string, () => string> = {
        cfg_server_host: () => m.cfg_server_host_hint(),
        cfg_server_port_fallback: () => m.cfg_server_port_fallback_hint(),
        cfg_log_file: () => m.cfg_log_file_hint(),
        cfg_app_language: () => m.cfg_app_language_hint(),
        cfg_app_open_browser: () => m.cfg_app_open_browser_hint(),
        cfg_pixiv_proxy: () => m.cfg_pixiv_proxy_hint(),
        cfg_pixiv_bypass_sni: () => m.cfg_pixiv_bypass_sni_hint(),
        cfg_pixiv_state_file: () => m.cfg_pixiv_state_file_hint(),
        cfg_download_referer: () => m.cfg_download_referer_hint(),
        cfg_download_file_group_template: () => m.cfg_download_file_group_template_hint(),
        cfg_download_save_metadata: () => m.cfg_download_save_metadata_hint(),
        cfg_download_ugoira_format: () => m.cfg_download_ugoira_format_hint(),
        cfg_download_store_file: () => m.cfg_download_store_file_hint(),
        cfg_inbox_buffer_size: () => m.cfg_inbox_buffer_size_hint(),
        cfg_image_upstream: () => m.cfg_image_upstream_hint(),
        cfg_image_cache_max_size_mb: () => m.cfg_image_cache_max_size_mb_hint(),
        cfg_search_sample_pages: () => m.cfg_search_sample_pages_hint(),
        cfg_search_sample_concurrency: () => m.cfg_search_sample_concurrency_hint(),
    };
    return (field: FieldSpec) => {
        const key = cfgMessageKey(field);
        return map[key]?.();
    };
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
    };
    return (sectionId: string) => map[sectionId]?.() ?? sectionId;
}

// useFieldEnumLabel renders a friendlier label for select-control enum
// values where the raw code reads poorly (e.g. `app.language`'s
// `en`/`zh-CN`/`ja`/`auto`). Endonyms aren't localized — picking the
// language you read should never depend on the current UI language;
// only "auto" is translated. Most enums (log.level, log.format,
// download.ugoira.format, …) are technical strings and pass through.
export function useFieldEnumLabel(): (field: FieldSpec, value: string) => string {
    const m = useMessages();
    return (field, value) => {
        if (field.key === "app.language") {
            switch (value) {
                case "auto":
                    return m.cfg_app_language_auto();
                case "en":
                    return "English";
                case "zh-CN":
                    return "简体中文";
                case "zh-TW":
                    return "繁體中文";
                case "ja":
                    return "日本語";
            }
        }
        if (field.key === "app.update.channel") {
            switch (value) {
                case "stable":
                    return m.cfg_app_update_channel_stable();
                case "beta":
                    return m.cfg_app_update_channel_beta();
                case "alpha":
                    return m.cfg_app_update_channel_alpha();
            }
        }
        return value;
    };
}

export function useSectionDescription(): (sectionId: string) => string | undefined {
    const m = useMessages();
    const map: Record<string, () => string> = {
        app: () => m.settings_section_app_desc(),
        pixiv: () => m.settings_section_pixiv_desc(),
        download: () => m.settings_section_download_desc(),
        image: () => m.settings_section_image_desc(),
        system: () => m.settings_section_system_desc(),
    };
    return (sectionId: string) => map[sectionId]?.();
}
