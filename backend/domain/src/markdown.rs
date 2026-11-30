use linkify::{LinkFinder, LinkKind};
use pulldown_cmark::{
    Alignment, CodeBlockKind, Event, HeadingLevel, LinkType, Options, Parser, Tag, TagEnd,
};
use url::Url;

use crate::seo::escape_html;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum HeadingTopLevel {
    H2 = 2,
    #[default]
    H3 = 3,
    H4 = 4,
}

const HEADING_CLASSES: [&str; 2] = ["text-base font-semibold", "text-sm font-semibold"];
const EXTERNAL_LINK_ATTRS: &str = "target=\"_blank\" rel=\"noopener noreferrer nofollow ugc\" class=\"link inline underline focus-visible:status-focused\"";

#[derive(Debug, Clone)]
struct PendingImage {
    safe_url: Option<String>,
    alt: String,
}

fn heading_depth(level: HeadingLevel) -> usize {
    match level {
        HeadingLevel::H1 => 0,
        HeadingLevel::H2 => 1,
        HeadingLevel::H3 => 2,
        HeadingLevel::H4 => 3,
        HeadingLevel::H5 => 4,
        HeadingLevel::H6 => 5,
    }
}

/// Keeps only absolute `http(s)` and `mailto:` links so relative paths or
/// script URLs cannot resolve against the page rendering user text.
pub fn safe_markdown_url(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().any(char::is_control) {
        return None;
    }
    let parsed = Url::parse(trimmed).ok()?;
    match parsed.scheme() {
        "http" | "https" | "mailto" => Some(trimmed.to_string()),
        _ => None,
    }
}

// Tiptap stores underlining as a pair of plain inline tags. Match pairs
// within the same Markdown parent before rendering any of them.
fn underline_tokens(events: &[Event<'_>]) -> Vec<bool> {
    let mut paired = vec![false; events.len()];
    let mut openings = Vec::new();
    let mut depth = 0;
    for (index, event) in events.iter().enumerate() {
        match event {
            Event::Start(_) => depth += 1,
            Event::End(_) => {
                while openings.last().is_some_and(|&(level, _)| level == depth) {
                    openings.pop();
                }
                depth -= 1;
            }
            Event::InlineHtml(tag) if tag.as_ref() == "<u>" => openings.push((depth, index)),
            Event::InlineHtml(tag) if tag.as_ref() == "</u>" => {
                if let Some(&(level, opening)) = openings.last()
                    && level == depth
                {
                    openings.pop();
                    paired[opening] = true;
                    paired[index] = true;
                }
            }
            _ => {}
        }
    }
    paired
}

fn task_starts(events: &[Event<'_>]) -> Vec<bool> {
    let mut tasks = vec![false; events.len()];
    let mut lists = Vec::new();
    let mut items = Vec::new();
    for (index, event) in events.iter().enumerate() {
        match event {
            Event::Start(Tag::List(_)) => lists.push(index),
            Event::Start(Tag::Item) => items.push(index),
            Event::TaskListMarker(_) => {
                if let (Some(&list), Some(&item)) = (lists.last(), items.last()) {
                    tasks[list] = true;
                    tasks[item] = true;
                }
            }
            Event::End(TagEnd::List(_)) => {
                lists.pop();
            }
            Event::End(TagEnd::Item) => {
                items.pop();
            }
            _ => {}
        }
    }
    tasks
}

fn open_link(out: &mut String, url: &str) {
    out.push_str(&format!(
        "<a href=\"{}\" {EXTERNAL_LINK_ATTRS}>",
        escape_html(url)
    ));
}

fn append_autolinks(out: &mut String, text: &str, finder: &LinkFinder) {
    for span in finder.spans(text) {
        let label = span.as_str();
        let target = match span.kind() {
            Some(LinkKind::Email) => Some(format!("mailto:{label}")),
            Some(LinkKind::Url)
                if label
                    .get(..4)
                    .is_some_and(|s| s.eq_ignore_ascii_case("www.")) =>
            {
                Some(format!("http://{label}"))
            }
            Some(LinkKind::Url) => safe_markdown_url(label),
            _ => None,
        };
        if let Some(target) = target {
            open_link(out, &target);
            out.push_str(&escape_html(label));
            out.push_str("</a>");
        } else {
            out.push_str(&escape_html(label));
        }
    }
}

/// Renders user-written Markdown into sanitized HTML matching
/// `components/ui/markdown.tsx`: raw HTML is escaped except paired underline
/// markers, unsafe link schemes are
/// stripped, and images render as links so viewers never leak their IP address
/// to third-party hosts.
pub fn render_safe_markdown(input: &str, top_level: HeadingTopLevel) -> String {
    let options =
        Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH | Options::ENABLE_TASKLISTS;
    let events: Vec<_> = Parser::new_ext(input, options).collect();
    let underline = underline_tokens(&events);
    let task = task_starts(&events);
    let mut finder = LinkFinder::new();
    finder.url_must_have_scheme(false);
    let mut alignment = Vec::new();
    let mut column = 0;

    let mut out = String::from("<div class=\"space-y-3 text-sm leading-relaxed break-words\">");
    let mut link_stack: Vec<bool> = Vec::new();
    let mut pending_image: Option<PendingImage> = None;
    let mut in_code_block = false;
    let mut in_table_head = false;
    let mut table_body_open = false;

    for (index, (event, underlined)) in events.into_iter().zip(underline).enumerate() {
        if let Some(image) = pending_image.as_mut() {
            match event {
                Event::Text(text) | Event::Code(text) => {
                    image.alt.push_str(&text);
                    continue;
                }
                Event::SoftBreak | Event::HardBreak => {
                    image.alt.push(' ');
                    continue;
                }
                Event::End(TagEnd::Image) => {
                    let label = if image.alt.trim().is_empty() {
                        image.safe_url.as_deref().unwrap_or("")
                    } else {
                        image.alt.trim()
                    };
                    if let Some(ref safe) = image.safe_url
                        && !link_stack.contains(&true)
                    {
                        open_link(&mut out, safe);
                        out.push_str(&escape_html(label));
                        out.push_str("</a>");
                    } else {
                        out.push_str(&escape_html(label));
                    }
                    pending_image = None;
                    continue;
                }
                Event::Start(_) | Event::End(_) | Event::Html(_) | Event::InlineHtml(_) => {
                    continue;
                }
                _ => continue,
            }
        }

        match event {
            Event::Start(tag) => match tag {
                Tag::Paragraph => out.push_str("<p>"),
                Tag::Heading { level, .. } => {
                    let depth = heading_depth(level);
                    let tag_level = ((top_level as usize) + depth).min(6);
                    let class_name = HEADING_CLASSES[depth.min(HEADING_CLASSES.len() - 1)];
                    out.push_str(&format!("<h{tag_level} class=\"{class_name}\">"));
                }
                Tag::BlockQuote(_) => out.push_str(
                    "<blockquote class=\"flex flex-col gap-3 border-l-2 border-border pl-3 text-muted\">",
                ),
                Tag::CodeBlock(kind) => {
                    in_code_block = true;
                    let lang_attr = match kind {
                        CodeBlockKind::Fenced(lang) if !lang.trim().is_empty() => format!(
                            " data-language=\"{}\"",
                            escape_html(lang.split_whitespace().next().unwrap_or(""))
                        ),
                        _ => String::new(),
                    };
                    out.push_str(&format!(
                        "<pre class=\"overflow-x-auto rounded-md bg-default p-3 font-sans [&amp;>code]:bg-transparent [&amp;>code]:p-0\"{lang_attr}><code>"
                    ));
                }
                Tag::List(Some(start)) => {
                    out.push_str(&format!(
                        "<ol start=\"{start}\" class=\"list-decimal space-y-1 pl-5\">"
                    ));
                }
                Tag::List(None) => {
                    let classes = if task[index] {"list-none space-y-1"} else {"list-disc space-y-1 pl-5"};
                    out.push_str(&format!("<ul role=\"list\" class=\"{classes}\">"));
                }
                Tag::Item => {
                    let indent=if task[index] {" relative pl-6"} else {""};
                    out.push_str(&format!("<li class=\"[&amp;>ol]:mt-1 [&amp;>ul]:mt-1{indent}\">"));
                }
                Tag::Table(columns) => {
                    alignment = columns;
                    table_body_open = false;
                    out.push_str(
                        "<div class=\"overflow-x-auto\"><table class=\"w-full border-collapse text-left\">",
                    );
                }
                Tag::TableHead => {
                    column=0;
                    in_table_head = true;
                    out.push_str("<thead><tr>");
                }
                Tag::TableRow => {
                    column=0;
                    if !in_table_head && !table_body_open {
                        out.push_str("<tbody>");
                        table_body_open = true;
                    }
                    out.push_str("<tr>");
                }
                Tag::TableCell => {
                    let (tag,weight)=if in_table_head {("th"," font-semibold")}else{("td","")};
                    out.push_str(&format!("<{tag} class=\"border border-border px-2 py-1{weight}\""));
                    let align=match alignment.get(column) {
                        Some(Alignment::Left)=>Some("left"),
                        Some(Alignment::Center)=>Some("center"),
                        Some(Alignment::Right)=>Some("right"),
                        _=>None,
                    };
                    if let Some(align)=align {
                        out.push_str(&format!(" style=\"text-align:{align}\""));
                    }
                    out.push('>');
                    column+=1;
                }
                Tag::Emphasis => out.push_str("<em>"),
                Tag::Strong => out.push_str("<strong>"),
                Tag::Strikethrough => out.push_str("<del>"),
                Tag::Link { dest_url, link_type,.. } => {
                    let target=if link_type==LinkType::Email {
                        format!("mailto:{dest_url}")
                    } else {dest_url.into_string()};
                    if let Some(safe)=safe_markdown_url(&target) {
                        open_link(&mut out,&safe);
                        link_stack.push(true);
                    } else {
                        link_stack.push(false);
                    }
                }
                Tag::Image { dest_url, .. } => {
                    pending_image = Some(PendingImage {
                        safe_url: safe_markdown_url(&dest_url),
                        alt: String::new(),
                    });
                }
                Tag::HtmlBlock
                | Tag::FootnoteDefinition(_)
                | Tag::MetadataBlock(_)
                | Tag::DefinitionList
                | Tag::DefinitionListTitle
                | Tag::DefinitionListDefinition
                | Tag::Superscript
                | Tag::Subscript => {}
            },
            Event::End(tag_end) => match tag_end {
                TagEnd::Paragraph => out.push_str("</p>"),
                TagEnd::Heading(level) => {
                    let tag_level = ((top_level as usize) + heading_depth(level)).min(6);
                    out.push_str(&format!("</h{tag_level}>"));
                }
                TagEnd::BlockQuote(_) => out.push_str("</blockquote>"),
                TagEnd::CodeBlock => {
                    in_code_block = false;
                    out.push_str("</code></pre>");
                }
                TagEnd::List(true) => out.push_str("</ol>"),
                TagEnd::List(false) => out.push_str("</ul>"),
                TagEnd::Item => out.push_str("</li>"),
                TagEnd::Table => {
                    if table_body_open {
                        out.push_str("</tbody>");
                        table_body_open = false;
                    }
                    out.push_str("</table></div>");
                }
                TagEnd::TableHead => {
                    in_table_head = false;
                    out.push_str("</tr></thead>");
                }
                TagEnd::TableRow => out.push_str("</tr>"),
                TagEnd::TableCell => {
                    if in_table_head {
                        out.push_str("</th>");
                    } else {
                        out.push_str("</td>");
                    }
                }
                TagEnd::Emphasis => out.push_str("</em>"),
                TagEnd::Strong => out.push_str("</strong>"),
                TagEnd::Strikethrough => out.push_str("</del>"),
                TagEnd::Link => {
                    if link_stack.pop() == Some(true) {
                        out.push_str("</a>");
                    }
                }
                TagEnd::Image
                | TagEnd::HtmlBlock
                | TagEnd::FootnoteDefinition
                | TagEnd::MetadataBlock(_)
                | TagEnd::DefinitionList
                | TagEnd::DefinitionListTitle
                | TagEnd::DefinitionListDefinition
                | TagEnd::Superscript
                | TagEnd::Subscript => {}
            },
            Event::InlineHtml(tag) if underlined => {
                out.push_str(if tag.as_ref() == "<u>" { "<u>" } else { "</u>" });
            }
            Event::Text(text) if !in_code_block && link_stack.is_empty() => {
                append_autolinks(&mut out,&text,&finder);
            }
            Event::Text(text) | Event::Html(text) | Event::InlineHtml(text) => {
                out.push_str(&escape_html(&text));
            }
            Event::Code(code) => {
                if in_code_block {
                    out.push_str(&escape_html(&code));
                } else {
                    out.push_str("<code class=\"rounded-md bg-default px-1 font-sans text-[0.9em]\">");
                    out.push_str(&escape_html(&code));
                    out.push_str("</code>");
                }
            }
            Event::SoftBreak | Event::HardBreak => out.push_str("<br>"),
            Event::Rule => out.push_str("<hr class=\"border-border\">"),
            Event::TaskListMarker(checked) => {
                let label = if checked { "Done" } else { "Not done" };
                let check = if checked {r#"<path d="m16 9-5.5 5.5L8 12"/>"#} else {""};
                out.push_str(&format!(r#"<svg role="img" aria-label="{label}" class="absolute top-[0.2em] left-0 size-4 text-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/>{check}</svg>"#));
            }
            Event::FootnoteReference(_) | Event::InlineMath(_) | Event::DisplayMath(_) => {}
        }
    }

    out.push_str("</div>");
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_shared_markdown_fixtures() {
        #[derive(serde::Deserialize)]
        struct Fixture {
            name: String,
            source: String,
            contains: Vec<String>,
            anchors: usize,
        }
        let cases: Vec<Fixture> =
            serde_json::from_str(include_str!("../../../shared/markdown-parity.json"))
                .expect("fixtures");
        for case in cases {
            let html = render_safe_markdown(&case.source, HeadingTopLevel::H2);
            for fragment in &case.contains {
                assert!(
                    html.contains(fragment),
                    "{} missing {fragment} in {html}",
                    case.name
                );
            }
            assert_eq!(html.matches("<a ").count(), case.anchors, "{}", case.name);
        }
    }
    #[test]
    fn escapes_raw_html_and_strips_unsafe_links() {
        let md = "<script>alert(1)</script>\n\n[bad](javascript:alert(1)) and [rel](/feed) and [ok](https://betabook.ca)";
        let html = render_safe_markdown(md, HeadingTopLevel::H3);
        assert!(!html.contains("<script>"));
        assert!(html.contains("&lt;script&gt;alert(1)&lt;/script&gt;"));
        assert!(!html.contains("javascript:"));
        assert!(!html.contains("href=\"/feed\""));
        assert!(html.contains("href=\"https://betabook.ca\""));
        assert!(html.contains("rel=\"noopener noreferrer nofollow ugc\""));
    }

    #[test]
    fn renders_balanced_plain_underline_tags_and_escapes_other_html() {
        let md = "<u>**Day one**</u> and `<u>code</u>` and <u onclick=\"alert(1)\">raw</u> and <u>unclosed";
        let html = render_safe_markdown(md, HeadingTopLevel::H3);
        assert!(html.contains("<u><strong>Day one</strong></u>"));
        assert!(html.contains("&lt;u&gt;code&lt;/u&gt;"));
        assert!(html.contains("&lt;u onclick="));
        assert!(html.contains("raw&lt;/u&gt; and &lt;u&gt;unclosed"));
    }

    #[test]
    fn renders_remote_images_as_links_never_img() {
        let md = "![topo](https://example.com/topo.png) and ![bad](javascript:evil())";
        let html = render_safe_markdown(md, HeadingTopLevel::H3);
        assert!(!html.contains("<img"));
        assert!(html.contains("<a href=\"https://example.com/topo.png\""));
        assert!(html.contains(">topo</a>"));
        assert!(!html.contains("javascript:"));
        assert!(html.contains("bad"));
    }

    #[test]
    fn shifts_headings_and_renders_gfm_features() {
        let md = "# Top\n\n## Sub\n\n- [x] Sent\n- [ ] Project\n\nLine 1\nLine 2\n\n| A | B |\n| --- | --- |\n| 1 | 2 |";
        let html = render_safe_markdown(md, HeadingTopLevel::H3);
        assert!(html.contains("<h3 class=\"text-base font-semibold\">Top</h3>"));
        assert!(html.contains("<h4 class=\"text-sm font-semibold\">Sub</h4>"));
        assert!(html.contains("aria-label=\"Done\""));
        assert!(html.contains("aria-label=\"Not done\""));
        assert!(html.contains("Line 1<br>Line 2"));
        assert!(html.contains("<thead><tr><th"));
        assert!(html.contains("<tbody><tr><td"));
    }
}
