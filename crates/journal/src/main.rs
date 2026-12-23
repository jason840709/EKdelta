use ekdelta_journal::{IMAGE, Variant, starter};
use std::{env, fs, path::PathBuf};
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = env::args_os().skip(1);
    let usage = "用法：ekdelta-journal 新目錄 [--figure]；目錄不可已存在";
    let dest = PathBuf::from(args.next().ok_or(usage)?);
    let variant = match args.next() {
        None => Variant::Original,
        Some(flag) if flag == "--figure" && args.next().is_none() => Variant::WithSyntheticFigure,
        _ => return Err(usage.into()),
    };
    let project = starter(variant)?;
    fs::create_dir(&dest)?;
    fs::write(dest.join("manuscript.md"), project.markdown)?;
    if let Some(image) = project.image {
        fs::create_dir(dest.join("figs"))?;
        fs::write(dest.join(IMAGE), image)?;
    }
    // Publish main.tex only after every referenced input exists.
    fs::write(dest.join("main.tex"), project.tex)?;
    Ok(())
}
