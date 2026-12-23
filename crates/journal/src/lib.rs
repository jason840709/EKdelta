//! REVTeX starter project. Only the reviewed built-in template enters this path.
//! Not an arbitrary Markdown/TeX reader. Never call the internal emitters on user input.
mod figure;
use std::fmt::Write;

const SEED: &str = include_str!("../../../templates/international-paper.md");
pub const IMAGE: &str = "figs/fig1.pdf";
const PREAMBLE: &str = r"\documentclass[aps,prl,reprint,letterpaper,superscriptaddress,numerical,twoside,showkeys,longbibliography,nobibnotes,nofootinbib,preprintnumbers,amsmath,amssymb]{revtex4-2}
\usepackage{graphicx}
\begin{document}
";
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Variant {
    Original,
    WithSyntheticFigure,
}
pub struct Project {
    pub markdown: String,
    pub tex: String,
    pub image: Option<Vec<u8>>,
}

fn inline(line: &str) -> String {
    let mut out = String::new();
    for (i, p) in line.split('`').enumerate() {
        if i % 2 == 0 {
            out.push_str(
                &p.replace("[@eq:channel]", r"\eqref{eq:channel}")
                    .replace("[@tbl:samples]", r"\ref{tbl:samples}"),
            );
        } else {
            out.push_str(r"\texttt{");
            for c in p.chars() {
                if "{}#$_%&".contains(c) {
                    out.push('\\');
                }
                out.push(c);
            }
            out.push('}');
        }
    }
    out
}
fn front(meta: &str, abstract_text: &str) -> Result<String, &'static str> {
    let rows = meta
        .lines()
        .map(|l| l.split_once(": ").ok_or("前置資料缺值"))
        .collect::<Result<Vec<_>, _>>()?;
    let get = |name| {
        rows.iter()
            .find(|(k, _)| *k == name)
            .map(|(_, v)| *v)
            .ok_or("缺少前置欄位")
    };
    let mut out = String::from(PREAMBLE);
    writeln!(
        out,
        "\\preprint{{{}}}\n\\title[{}]{{{}}}",
        get("preprint")?,
        get("short-title")?,
        get("title")?
    )
    .unwrap();
    for (name, value) in &rows {
        match *name {
            "author" | "email" | "affiliation" | "date" => {
                writeln!(out, "\\{name}{{{value}}}").unwrap()
            }
            "preprint" | "short-title" | "title" | "keywords" => {}
            _ => return Err("未支援的前置欄位"),
        }
    }
    writeln!(
        out,
        "\\begin{{abstract}}\n{}\n\\end{{abstract}}\n\\keywords{{{}}}\n\\maketitle",
        inline(abstract_text),
        get("keywords")?
    )
    .unwrap();
    Ok(out)
}
fn table(block: &str, wide: bool) -> Result<String, &'static str> {
    let (grid, cap) = block.split_once("\n\n: ").ok_or("缺表說明")?;
    let (title, id) = cap
        .strip_suffix('}')
        .and_then(|c| c.split_once(" {#"))
        .ok_or("缺表標籤")?;
    let env = if wide { "table*" } else { "table" };
    let mut out = format!(
        "\\begin{{{env}}}[t]\n\\caption{{{title}}}\\label{{{id}}}\n\\begin{{ruledtabular}}\n"
    );
    let mut rows = Vec::new();
    let mut spec = String::new();
    for (i, line) in grid.lines().enumerate() {
        // Do not split the mathematical absolute value in 1+|X|.
        let mut math = false;
        let mut cells = vec![String::new()];
        let mut body = line
            .strip_prefix('|')
            .and_then(|s| s.strip_suffix('|'))
            .ok_or("表格不完整")?
            .chars();
        for ch in body.by_ref() {
            if ch == '$' {
                math = !math;
            }
            if ch == '|' && !math {
                cells.push(String::new());
            } else {
                cells.last_mut().unwrap().push(ch);
            }
        }
        if math {
            return Err("表格數學未完成");
        }
        if i == 1 {
            for col in cells {
                spec.push(match col.trim() {
                    ":--" => 'l',
                    "--:" => 'r',
                    _ => return Err("不明對齊"),
                });
            }
        } else {
            rows.push(cells);
        }
    }
    writeln!(out, "\\begin{{tabular}}{{{spec}}}").unwrap();
    for (i, row) in rows.into_iter().enumerate() {
        if row.len() != spec.len() {
            return Err("表格欄數不符");
        }
        writeln!(
            out,
            "{} \\\\",
            row.iter().map(|v| v.trim()).collect::<Vec<_>>().join(" & ")
        )
        .unwrap();
        if i == 0 {
            out.push_str("\\hline\n");
        }
    }
    writeln!(
        out,
        "\\end{{tabular}}\n\\end{{ruledtabular}}\n\\end{{{env}}}"
    )
    .unwrap();
    Ok(out)
}

fn bibliography(body: &str, entries: &str) -> Result<String, &'static str> {
    let mut rows = entries
        .lines()
        .map(|l| l.split_once(": ").ok_or("缺書目鍵"))
        .collect::<Result<Vec<_>, _>>()?;
    let mut order = Vec::new();
    for part in body.split(r"\cite{").skip(1) {
        for key in part.split_once('}').ok_or("引用未完成")?.0.split(',') {
            if !rows.iter().any(|(k, _)| *k == key) {
                return Err("引用未列於書目");
            }
            if !order.contains(&key) {
                order.push(key);
            }
        }
    }
    rows.sort_by_key(|(key, _)| order.iter().position(|k| k == key).unwrap_or(usize::MAX));
    let mut out = format!("\\begin{{thebibliography}}{{{}}}\n", rows.len());
    for (key, entry) in rows {
        writeln!(out, "\\bibitem{{{key}}} {entry}").unwrap();
    }
    out.push_str("\\end{thebibliography}\n");
    Ok(out)
}

fn fence<'a>(text: &'a str, tag: &str) -> Result<(&'a str, &'a str), &'static str> {
    let s = text
        .strip_prefix(&format!("```{tag}\n"))
        .ok_or("範本圍欄不符")?;
    let (inside, rest) = s.split_once("```").ok_or("缺圍欄結尾")?;
    Ok((inside.trim(), rest.trim()))
}

/// Convert the shipping 1.3.2 starter to an editable submission source.
/// The second variant materializes a real synthetic figure, never a missing-file placeholder.
pub fn starter(variant: Variant) -> Result<Project, &'static str> {
    let example = "![Conductance map caption.](figs/fig1.pdf)";
    let mut markdown = SEED.to_owned();
    let image = if variant == Variant::WithSyntheticFigure {
        let begin = markdown
            .find("Figures require an image")
            .ok_or("缺示範區")?;
        let end = markdown.find("# Discussion").ok_or("缺討論章")?;
        if !markdown[begin..end].contains(example) {
            return Err("範例圖路徑已變更");
        }
        markdown.replace_range(begin..end,"The synthetic image in Fig. [@fig:map] demonstrates figure placement and is not an experimental result.\n\n![Synthetic conductance map. Horizontal: gate voltage; vertical: temperature. Warm colors denote higher conductance.](figs/fig1.pdf){#fig:map}\n\n");
        Some(figure::map())
    } else {
        None
    };
    let (meta, s) = fence(&markdown, "revtex-frontmatter")?;
    let (abs, mut s) = fence(s, "revtex-abstract")?;
    let mut out = front(meta, abs)?;
    let mut bib = None;
    while !s.is_empty() {
        if s.starts_with("```revtex-wide") {
            let (block, rest) = fence(s, "revtex-wide")?;
            let (grid, text) = block.rsplit_once("\n\n").ok_or("缺跨欄文字")?;
            out.push_str(&table(grid, true)?);
            writeln!(
                out,
                "\\begin{{widetext}}\n{}\n\\end{{widetext}}",
                inline(text)
            )
            .unwrap();
            s = rest;
        } else if s.starts_with("```revtex-acknowledgments") {
            let (ack, rest) = fence(s, "revtex-acknowledgments")?;
            writeln!(
                out,
                "\\begin{{acknowledgments}}\n{}\n\\end{{acknowledgments}}",
                inline(ack)
            )
            .unwrap();
            s = rest;
        } else if s.starts_with("```revtex-bibliography") {
            let (entries, rest) = fence(s, "revtex-bibliography")?;
            bib = Some(entries);
            s = rest;
        } else if s.starts_with("```revtex-appendix") {
            let ("", rest) = fence(s, "revtex-appendix")? else {
                return Err("附錄標記應為空");
            };
            out.push_str("\\appendix\n");
            s = rest;
        } else if s.starts_with("```") {
            let (code, rest) = fence(s, "")?;
            if code != example {
                return Err("範例碼已改變");
            }
            writeln!(out, "\\begin{{verbatim}}\n{code}\n\\end{{verbatim}}").unwrap();
            s = rest;
        } else if s.starts_with('|') {
            let (grid, rest) = s.split_once("\n\n: ").ok_or("無表說明")?;
            let (caption, rest) = rest.split_once("\n\n").ok_or("缺表結尾")?;
            out.push_str(&table(&format!("{grid}\n\n: {caption}"), false)?);
            s = rest;
        } else {
            let (p, rest) = s.split_once("\n\n").unwrap_or((s, ""));
            if let Some(title) = p.strip_prefix("# ") {
                writeln!(out, "\\section{{{title}}}").unwrap();
            } else if let Some(q) = p.strip_prefix("> ") {
                writeln!(out, "\\begin{{quote}}\n{}\n\\end{{quote}}", inline(q)).unwrap();
            } else if let Some(e) = p.strip_prefix("$$\n") {
                let (formula, suffix) = e.split_once("\n$$").ok_or("缺公式結尾")?;
                // The covariance formula in this fixed PRL seed needs both columns.
                let wide = formula.starts_with(r"\sigma_G^2");
                if wide {
                    out.push_str("\\begin{widetext}\n");
                }
                out.push_str("\\begin{equation}");
                if !suffix.is_empty() {
                    let id = suffix
                        .strip_prefix(" {#")
                        .and_then(|v| v.strip_suffix('}'))
                        .ok_or("公式標籤無效")?;
                    write!(out, "\\label{{{id}}}").unwrap();
                }
                writeln!(out, "\n{formula}\n\\end{{equation}}").unwrap();
                if wide {
                    out.push_str("\\end{widetext}\n");
                }
            } else if let Some(fig) = p.strip_prefix("![") {
                let cap = fig
                    .strip_suffix("](figs/fig1.pdf){#fig:map}")
                    .filter(|_| image.is_some())
                    .ok_or("缺圖，停止建立專案")?;
                writeln!(out,"\\begin{{figure}}[t]\n\\centering\n\\includegraphics[width=\\columnwidth]{{{IMAGE}}}\n\\caption{{{cap}}}\\label{{fig:map}}\n\\end{{figure}}").unwrap();
            } else {
                out.push_str(&inline(p).replace("[@fig:map]", r"\ref{fig:map}"));
                out.push_str("\n\n");
            }
            s = rest.trim();
        }
    }
    out.push_str(&bibliography(&out, bib.ok_or("缺書目")?)?);
    out.push_str("\\end{document}\n");
    Ok(Project {
        markdown,
        tex: out,
        image,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn original() {
        let p = starter(Variant::Original).unwrap();
        assert_eq!(p.markdown, SEED);
        assert!(p.image.is_none());
        assert!(!p.tex.contains("\\includegraphics"));
        assert_eq!(p.tex.matches("\\begin{equation}").count(), 3);
        assert_eq!(p.tex.matches("\\author{").count(), 2);
        assert_eq!(p.tex.matches("\\bibitem{").count(), 4);
        assert!(
            p.tex.find("\\bibitem{sondhi1997}").unwrap()
                < p.tex.find("\\bibitem{bardeen1961}").unwrap()
        );
        assert!(p.tex.contains("1+|X|"));
        assert!(p.tex.contains("\\ref{tbl:samples}"));
        assert!(p.tex.contains("\\eqref{eq:channel}"));
        assert!(p.tex.contains("\\begin{table*}"));
        assert!(p.tex.contains("\\appendix"));
    }
    #[test]
    fn with_figure() {
        let p = starter(Variant::WithSyntheticFigure).unwrap();
        assert!(
            p.tex
                .contains(r"\includegraphics[width=\columnwidth]{figs/fig1.pdf}")
        );
        assert!(!p.tex.contains("placeholder"));
        assert!(p.image.unwrap().starts_with(b"%PDF-"));
    }
    #[test]
    fn dangling_citation() {
        assert_eq!(
            bibliography(r"\cite{A,C}", "A: First\nB: Second").unwrap_err(),
            "引用未列於書目"
        );
    }
}
