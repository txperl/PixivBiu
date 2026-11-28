package download

import (
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"text/template"
	"time"
	"unicode/utf8"

	"github.com/txperl/PixivBiu/internal/config"
)

func TestNaming_LongDirectoriesAndOutputGroup(t *testing.T) {
	long := strings.Repeat("中🌸", 100)
	out := mustRender(t, mustParse(t, "file", `{{.Title}}/{{.Title}}{{.Ext}}`), NameContext{Title: long, Ext: ".webp"})
	for _, segment := range strings.Split(filepath.ToSlash(out), "/") {
		if len(segment) > maxNameBytes || !utf8.ValidString(segment) {
			t.Fatalf("bad segment: %q", segment)
		}
	}
	reserved := map[string]struct{}{}
	for range 3 {
		paths := resolveOutputPaths(out, ".zip", true, reserved, func(string) bool { return false })
		if paths[2] != paths[0]+".json" || replaceExt(paths[0], ".zip") != paths[1] {
			t.Fatalf("unpaired outputs: %v", paths)
		}
		for _, p := range paths {
			limit := maxNameBytes
			if strings.HasSuffix(p, ".json") {
				limit += len(".json")
			}
			if len(filepath.Base(p)) > limit || !utf8.ValidString(p) {
				t.Fatalf("collision name exceeds budget: %q", p)
			}
			if _, ok := reserved[p]; ok {
				t.Fatalf("duplicate reservation: %q", p)
			}
			reserved[p] = struct{}{}
		}
	}
	checks := 0
	paths := resolveOutputPaths(out, ".zip", true, nil, func(string) bool {
		checks++
		return checks <= 10000 // bare name and all numbered suffixes are taken
	})
	if len(filepath.Base(paths[0])) > maxNameBytes || len(filepath.Base(paths[2])) > 255 {
		t.Fatal("random collision suffix overflowed")
	}
}

func TestPreviewNaming(t *testing.T) {
	base := t.TempDir()
	cfg := config.DownloadConfig{
		OutputDir:         `./downloads/{{.Now | date "2006-01-02"}}`,
		FileTemplate:      `{{.IllustID}}_{{.Title | trunc 80}}{{.Ext}}`,
		FileGroupTemplate: `{{.IllustID}}_{{.Title | trunc 80}}/{{.Index | pad 2}}{{.Ext}}`,
	}

	t.Run("defaults render cleanly", func(t *testing.T) {
		p := PreviewNaming(cfg, base, "/home/sample", base)
		outDir, single, multi := p.OutputDir, p.SinglePage, p.MultiPage
		if len(p.Errors) != 0 || len(p.Warnings) != 0 {
			t.Fatalf("defaults should render cleanly, got errs=%v warnings=%v", p.Errors, p.Warnings)
		}
		today := time.Now().Local().Format("2006-01-02")
		wantOut := filepath.Join(base, "downloads", today)
		if outDir != wantOut {
			t.Errorf("output_dir = %q, want %q", outDir, wantOut)
		}
		// Single page: Index 0, .jpg; sample Title has no forbidden chars.
		wantSingle := filepath.Join(wantOut, "123456789_Sample Work タイトル.jpg")
		if single != wantSingle {
			t.Errorf("single_page = %q, want %q", single, wantSingle)
		}
		// Multi page: Index 2 → "02" via pad, .png, in a per-title subdir.
		wantMulti := filepath.Join(wantOut, "123456789_Sample Work タイトル", "02.png")
		if multi != wantMulti {
			t.Errorf("multi_page = %q, want %q", multi, wantMulti)
		}
	})

	t.Run("a broken template isolates its own error", func(t *testing.T) {
		bad := cfg
		bad.FileTemplate = `{{.Title` // unterminated action → parse error
		p := PreviewNaming(bad, base, "/home/sample", base)
		outDir, single, multi, errs := p.OutputDir, p.SinglePage, p.MultiPage, p.Errors
		if outDir == "" {
			t.Error("output_dir should still render when only file_template is broken")
		}
		if single != "" {
			t.Errorf("single_page should be empty on a broken file_template, got %q", single)
		}
		if multi == "" {
			t.Error("multi_page should still render when only file_template is broken")
		}
		if _, ok := errs["download.file_template"]; !ok {
			t.Errorf("expected a per-key error for download.file_template, got %v", errs)
		}
		if _, ok := errs["download.output_dir"]; ok {
			t.Errorf("output_dir should not carry an error, got %v", errs)
		}
		if _, ok := errs["download.file_group_template"]; ok {
			t.Errorf("file_group_template should not carry an error, got %v", errs)
		}
	})

	t.Run("flat group template keeps pages distinct", func(t *testing.T) {
		flat := cfg
		flat.FileGroupTemplate = `{{.IllustID}}_{{.Title | trunc 80}}_p{{ .Index | pad 2 }}{{.Ext}}`
		p := PreviewNaming(flat, base, "/home/sample", base)
		if len(p.Errors) != 0 || len(p.Warnings) != 0 {
			t.Fatalf("flat template should render cleanly, got errs=%v warnings=%v", p.Errors, p.Warnings)
		}
		if want := filepath.Join(p.OutputDir, "123456789_Sample Work タイトル_p02.png"); p.MultiPage != want {
			t.Errorf("multi_page = %q, want %q", p.MultiPage, want)
		}
	})

	t.Run("group template without a page index warns", func(t *testing.T) {
		same := cfg
		same.FileGroupTemplate = `{{.IllustID}}/{{.Title}}{{.Ext}}`
		p := PreviewNaming(same, base, "/home/sample", base)
		if len(p.Errors) != 0 {
			t.Fatalf("unexpected errs=%v", p.Errors)
		}
		got := p.Warnings["download.file_group_template"]
		if len(got) != 1 || got[0] != WarnPagesShareName {
			t.Errorf("warnings = %v, want [%s]", p.Warnings, WarnPagesShareName)
		}
		if len(p.Warnings) != 1 {
			t.Errorf("only file_group_template should warn, got %v", p.Warnings)
		}
	})
}

func mustParse(t *testing.T, name, src string) *template.Template {
	t.Helper()
	tmpl, err := template.New(name).Funcs(funcMap()).Parse(src)
	if err != nil {
		t.Fatalf("parse %q: %v", name, err)
	}
	return tmpl
}

func mustRender(t *testing.T, tmpl *template.Template, ctx NameContext) string {
	t.Helper()
	r := &Renderer{FileName: tmpl}
	out, err := r.RenderRelativePath(tmpl, ctx)
	if err != nil {
		t.Fatalf("render: %v", err)
	}
	return out
}

func mustRenderRoot(t *testing.T, tmpl *template.Template, baseDir string, ctx NameContext) string {
	t.Helper()
	r := &Renderer{OutputDir: tmpl, BaseDir: baseDir}
	out, err := r.RenderRootPath(tmpl, ctx)
	if err != nil {
		t.Fatalf("render root: %v", err)
	}
	return out
}

func TestRenderPath_SanitizeWithoutExplicitFunc(t *testing.T) {
	// NameContext is normally pre-sanitised by the manager so slashes
	// in titles don't sneak in as separators. The post-render guard
	// is for other forbidden characters (colons, pipes, control bytes,
	// trailing dots) that slip through a template missing `| sanitize`.
	tmpl := mustParse(t, "file", `{{.Title}}{{.Ext}}`)
	out := mustRender(t, tmpl, NameContext{
		Title: `name:with*weird?chars<>|"`,
		Ext:   ".jpg",
	})
	if strings.ContainsAny(out, `\:*?"<>|`) {
		t.Errorf("forbidden character leaked: %q", out)
	}
}

func TestRenderPath_SlashInTemplateIsSeparator(t *testing.T) {
	// Literal `/` in the template is an explicit author choice for
	// subdirectories. It must not be escaped.
	tmpl := mustParse(t, "file", `{{.Title}}/{{.Ext}}.bin`)
	out := mustRender(t, tmpl, NameContext{Title: "folder", Ext: "a"})
	want := "folder" + string(filepathSep()) + "a.bin"
	if out != want {
		t.Errorf("want %q, got %q", want, out)
	}
}

func TestTrunc_CountsRunesNotBytes(t *testing.T) {
	// "曲奇" is 2 runes, 6 bytes in UTF-8. A byte-based trunc would
	// return "" for trunc 2; a rune-based trunc keeps "曲奇".
	tmpl := mustParse(t, "file", `{{.Title | trunc 2}}/{{.Title | trunc 120}}{{.Ext}}`)
	out := mustRender(t, tmpl, NameContext{
		Title: "曲奇可愛い",
		Ext:   ".jpg",
	})
	want := "曲奇" + string(filepathSep()) + "曲奇可愛い.jpg"
	if out != want {
		t.Errorf("want %q, got %q", want, out)
	}
}

func TestTrunc_ZeroReturnsEmpty(t *testing.T) {
	// Explicit trunc 0 is a "drop this segment" signal; leading
	// empty segments are skipped by RenderPath. Users should not
	// rely on this but the behaviour must be deterministic.
	tmpl := mustParse(t, "file", `{{.Title | trunc 0}}/real{{.Ext}}`)
	out := mustRender(t, tmpl, NameContext{Title: "whatever", Ext: ".bin"})
	if out != "real.bin" {
		t.Errorf("want %q, got %q", "real.bin", out)
	}
}

func TestSanitize_StripsSlashes(t *testing.T) {
	// The manager calls Sanitize on Title/UserName before building
	// NameContext. Verify that removes forward AND back slashes so a
	// pixiv title like "a/b" cannot sneak in a subdir.
	if got := Sanitize(`a/b\c`); got != "a_b_c" {
		t.Errorf("Sanitize: want %q, got %q", "a_b_c", got)
	}
}

func TestRenderPath_SubdirectoriesFromSlash(t *testing.T) {
	tmpl := mustParse(t, "group", `{{.Title}}/{{.Title}}_{{.Index | pad 2}}{{.Ext}}`)
	out := mustRender(t, tmpl, NameContext{
		Title: "Work",
		Index: 3,
		Ext:   ".jpg",
	})
	want := "Work" + string(filepathSep()) + "Work_03.jpg"
	if out != want {
		t.Errorf("want %q, got %q", want, out)
	}
}

func TestRenderPath_RejectTraversal(t *testing.T) {
	tmpl := mustParse(t, "evil", `../secret/{{.Title}}`)
	r := &Renderer{FileName: tmpl}
	_, err := r.RenderRelativePath(tmpl, NameContext{Title: "x"})
	if err == nil {
		t.Fatal("expected error for traversal segment, got nil")
	}
}

func TestRenderRelativePath_LeadingSlashNormalisedToRelative(t *testing.T) {
	// file_template / file_group_template are always relative to
	// output_dir; a user writing "/x/y" is misusing the template and
	// we normalise it to "x/y" rather than preserving the anchor.
	tmpl := mustParse(t, "file", `/leading/{{.Title}}{{.Ext}}`)
	out := mustRender(t, tmpl, NameContext{Title: "pic", Ext: ".jpg"})
	want := "leading" + string(filepathSep()) + "pic.jpg"
	if out != want {
		t.Errorf("leading-slash in file template should be relative: want %q, got %q", want, out)
	}
}

func TestRenderRootPath_PreservesAbsolute(t *testing.T) {
	root := filepath.Join(t.TempDir(), "pixiv")
	tmpl := mustParse(t, "root", filepath.ToSlash(root)+`/{{.Title}}`)
	out := mustRenderRoot(t, tmpl, "", NameContext{Title: "Work"})
	want := filepath.Join(root, "Work")
	if out != want {
		t.Errorf("absolute root lost: want %q, got %q", want, out)
	}
}

func TestRenderRootPath_HomeAnchorSurvives(t *testing.T) {
	home := t.TempDir()
	tmpl := mustParse(t, "root", `{{.Home}}/Downloads`)
	out := mustRenderRoot(t, tmpl, "", NameContext{Home: home})
	want := filepath.Join(home, "Downloads")
	if out != want {
		t.Errorf(".Home anchor lost: want %q, got %q", want, out)
	}
}

func TestRenderRootPath_RelativeStaysRelativeWithoutBaseDir(t *testing.T) {
	tmpl := mustParse(t, "root", `./downloads/{{.Title}}`)
	out := mustRenderRoot(t, tmpl, "", NameContext{Title: "Work"})
	want := "downloads" + string(filepathSep()) + "Work"
	if out != want {
		t.Errorf("relative root mangled: want %q, got %q", want, out)
	}
}

func TestRenderRootPath_RelativeResolvedAgainstBaseDir(t *testing.T) {
	base := t.TempDir()
	tmpl := mustParse(t, "root", `./downloads/{{.Title}}`)
	out := mustRenderRoot(t, tmpl, base, NameContext{Title: "Work"})
	want := filepath.Join(base, "downloads", "Work")
	if out != want {
		t.Errorf("relative root should anchor to BaseDir: want %q, got %q", want, out)
	}
}

func TestRenderRootPath_AbsoluteUntouchedWhenBaseDirSet(t *testing.T) {
	root := filepath.Join(t.TempDir(), "pixiv")
	tmpl := mustParse(t, "root", filepath.ToSlash(root)+`/{{.Title}}`)
	out := mustRenderRoot(t, tmpl, t.TempDir(), NameContext{Title: "Work"})
	want := filepath.Join(root, "Work")
	if out != want {
		t.Errorf("absolute root must ignore BaseDir: want %q, got %q", want, out)
	}
}

func TestRenderRootPath_RootAnchorIgnoresBaseDir(t *testing.T) {
	tmpl := mustParse(t, "root", `/mnt/pixiv/{{.Title}}`)
	out := mustRenderRoot(t, tmpl, t.TempDir(), NameContext{Title: "Work"})
	want := filepath.FromSlash("/mnt/pixiv/Work")
	if out != want {
		t.Errorf("root-anchored path must ignore BaseDir: want %q, got %q", want, out)
	}
}

func TestRenderRootPath_HomeAnchoredTemplateUntouchedWhenBaseDirSet(t *testing.T) {
	home := t.TempDir()
	tmpl := mustParse(t, "root", `{{.Home}}/Downloads`)
	out := mustRenderRoot(t, tmpl, t.TempDir(), NameContext{Home: home})
	want := filepath.Join(home, "Downloads")
	if out != want {
		t.Errorf("{{.Home}}-anchored template must ignore BaseDir: want %q, got %q", want, out)
	}
}

func TestRenderRootPath_BareRootIsLegal(t *testing.T) {
	// output_dir: "/" is a degenerate but legal input (download directly
	// under filesystem root). It must not error like RenderRelativePath
	// does on empty cleaned-segment lists.
	tmpl := mustParse(t, "root", `/`)
	out := mustRenderRoot(t, tmpl, "", NameContext{})
	want := string(filepath.Separator)
	if out != want {
		t.Errorf("bare root: want %q, got %q", want, out)
	}
}

func TestRenderRootPath_WindowsDriveLetter(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("windows drive letter parsing only meaningful on Windows")
	}
	tmpl := mustParse(t, "root", `C:\pixiv\{{.Title}}`)
	out := mustRenderRoot(t, tmpl, "", NameContext{Title: "Work"})
	want := `C:\pixiv\Work`
	if out != want {
		t.Errorf("drive-letter root lost: want %q, got %q", want, out)
	}
}

func TestRenderPath_TruncatesLongFilenamePreservingExt(t *testing.T) {
	long := strings.Repeat("あ", 400) // 3 bytes per rune under UTF-8
	tmpl := mustParse(t, "file", `{{.Title}}{{.Ext}}`)
	out := mustRender(t, tmpl, NameContext{Title: long, Ext: ".jpg"})
	if !strings.HasSuffix(out, ".jpg") {
		t.Errorf("extension lost in truncation: %q", out)
	}
	if len(out) > 255 {
		t.Errorf("filename exceeds 255 bytes: %d", len(out))
	}
}

func TestSanitize_ControlAndTrailingDots(t *testing.T) {
	got := Sanitize("hi\x01there..")
	if strings.ContainsAny(got, "\x00\x01\x02") {
		t.Errorf("control char leaked: %q", got)
	}
	if strings.HasSuffix(got, ".") {
		t.Errorf("trailing dot not trimmed: %q", got)
	}
}

func TestFuncMap_DateHandlesZero(t *testing.T) {
	tmpl := mustParse(t, "d", `{{.CreatedAt | date "2006-01-02"}}`)
	var buf strings.Builder
	if err := tmpl.Execute(&buf, NameContext{CreatedAt: time.Time{}}); err != nil {
		t.Fatalf("execute: %v", err)
	}
	if buf.String() != "" {
		t.Errorf("zero time should render empty, got %q", buf.String())
	}
}

func TestResolveCollision_FreePathUnchanged(t *testing.T) {
	got := resolveCollisionWith("/dl/a.jpg", nil, func(string) bool { return false })
	if got != "/dl/a.jpg" {
		t.Errorf("free path: want %q, got %q", "/dl/a.jpg", got)
	}
}

func TestResolveCollision_DiskCollisionBumps(t *testing.T) {
	disk := map[string]struct{}{"/dl/a.jpg": {}}
	exists := func(p string) bool { _, ok := disk[p]; return ok }
	got := resolveCollisionWith("/dl/a.jpg", nil, exists)
	if got != "/dl/a (1).jpg" {
		t.Errorf("want %q, got %q", "/dl/a (1).jpg", got)
	}
}

func TestResolveCollision_ReservedOnlyBumps(t *testing.T) {
	reserved := map[string]struct{}{"/dl/a.jpg": {}}
	got := resolveCollisionWith("/dl/a.jpg", reserved, func(string) bool { return false })
	if got != "/dl/a (1).jpg" {
		t.Errorf("want %q, got %q", "/dl/a (1).jpg", got)
	}
}

func TestResolveCollision_CascadesPastSiblings(t *testing.T) {
	// Disk holds the base; reserved holds (1). Should pick (2).
	disk := map[string]struct{}{"/dl/a.jpg": {}}
	exists := func(p string) bool { _, ok := disk[p]; return ok }
	reserved := map[string]struct{}{"/dl/a (1).jpg": {}}
	got := resolveCollisionWith("/dl/a.jpg", reserved, exists)
	if got != "/dl/a (2).jpg" {
		t.Errorf("want %q, got %q", "/dl/a (2).jpg", got)
	}
}

func TestResolveCollision_ExtensionlessPath(t *testing.T) {
	disk := map[string]struct{}{"/dl/README": {}}
	exists := func(p string) bool { _, ok := disk[p]; return ok }
	got := resolveCollisionWith("/dl/README", nil, exists)
	if got != "/dl/README (1)" {
		t.Errorf("extensionless: want %q, got %q", "/dl/README (1)", got)
	}
}

func TestResolveCollision_FallbackAfter9999Attempts(t *testing.T) {
	// Every numbered candidate is taken; the 8-hex random fallback
	// is free. The returned path must satisfy `free` — the prior
	// implementation returned the first random suffix without
	// checking, so this is the regression test for that contract.
	exists := func(p string) bool {
		if p == "/dl/a.jpg" {
			return true
		}
		if !strings.HasPrefix(p, "/dl/a (") || !strings.HasSuffix(p, ").jpg") {
			return false
		}
		inner := strings.TrimSuffix(strings.TrimPrefix(p, "/dl/a ("), ").jpg")
		// Numbered suffixes are 1..4 decimal digits; the random
		// fallback is exactly 8 hex chars. Mark everything else taken.
		return len(inner) <= 4
	}
	got := resolveCollisionWith("/dl/a.jpg", nil, exists)
	if exists(got) {
		t.Fatalf("fallback returned a path the predicate marks taken: %q", got)
	}
	if !strings.HasPrefix(got, "/dl/a (") || !strings.HasSuffix(got, ").jpg") {
		t.Fatalf("fallback shape unexpected: %q", got)
	}
	hexPart := strings.TrimSuffix(strings.TrimPrefix(got, "/dl/a ("), ").jpg")
	if len(hexPart) != 8 {
		t.Errorf("fallback hex suffix length: want 8, got %d (%q)", len(hexPart), hexPart)
	}
}

func TestResolveCollisionPair_BothFreeNoSuffix(t *testing.T) {
	gotBase, gotAlt := resolveCollisionPairWith("/dl/a.webp", ".zip", nil, func(string) bool { return false })
	if gotBase != "/dl/a.webp" || gotAlt != "/dl/a.zip" {
		t.Errorf("want (a.webp, a.zip), got (%q, %q)", gotBase, gotAlt)
	}
}

func TestResolveCollisionPair_ZipTakenForcesBump(t *testing.T) {
	// Only the .zip variant is on disk; the resolver must still bump
	// the .webp side to keep both extensions sharing a suffix.
	disk := map[string]struct{}{"/dl/a.zip": {}}
	exists := func(p string) bool { _, ok := disk[p]; return ok }
	gotBase, gotAlt := resolveCollisionPairWith("/dl/a.webp", ".zip", nil, exists)
	if gotBase != "/dl/a (1).webp" || gotAlt != "/dl/a (1).zip" {
		t.Errorf("want (a (1).webp, a (1).zip), got (%q, %q)", gotBase, gotAlt)
	}
}

func TestResolveCollisionPair_FinalTakenForcesBump(t *testing.T) {
	disk := map[string]struct{}{"/dl/a.webp": {}}
	exists := func(p string) bool { _, ok := disk[p]; return ok }
	gotBase, gotAlt := resolveCollisionPairWith("/dl/a.webp", ".zip", nil, exists)
	if gotBase != "/dl/a (1).webp" || gotAlt != "/dl/a (1).zip" {
		t.Errorf("want (a (1).webp, a (1).zip), got (%q, %q)", gotBase, gotAlt)
	}
}

func TestResolveCollisionPair_StaggeredTakenSkipsToCommonFree(t *testing.T) {
	// .webp is taken at n=0 only; .zip is taken at n=1 only. n=0 and
	// n=1 each fail (one variant taken); n=2 is where both are free.
	disk := map[string]struct{}{
		"/dl/a.webp":    {},
		"/dl/a (1).zip": {},
	}
	exists := func(p string) bool { _, ok := disk[p]; return ok }
	gotBase, gotAlt := resolveCollisionPairWith("/dl/a.webp", ".zip", nil, exists)
	if gotBase != "/dl/a (2).webp" || gotAlt != "/dl/a (2).zip" {
		t.Errorf("want n=2 pair, got (%q, %q)", gotBase, gotAlt)
	}
}

// filepathSep returns the OS path separator as a string. Used in
// assertions that check joined subdirectories.
func filepathSep() rune {
	return filepath.Separator
}
