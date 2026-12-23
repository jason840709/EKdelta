//! Deterministic, entirely synthetic 2-D test signal. No font or external resource.
use std::fmt::Write;
pub fn map() -> Vec<u8> {
    let mut pixels = String::new();
    for y in (0..64_i32).rev() {
        for x in 0..192_i32 {
            let width = 4 + y / 6;
            let d = (x - 96).abs() - (48 - y / 2);
            let t = 255 * width * width / (d * d + width * width);
            write!(
                pixels,
                "{:02x}{:02x}{:02x}",
                20 + 222 * t / 255,
                38 + 144 * t / 255,
                82 + 80 * t / 255 - 138 * t * t / 65025
            )
            .unwrap();
        }
        pixels.push('\n');
    }
    pixels.push_str(">\n");
    let stream = "q 192 0 0 64 0 0 cm /I Do Q\n";
    let objects=[
        "<< /Type /Catalog /Pages 2 0 R >>".to_string(),
        "<< /Type /Pages /Count 1 /Kids [3 0 R] >>".to_string(),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 192 64] /Resources << /XObject << /I 5 0 R >> >> /Contents 4 0 R >>".to_string(),
        format!("<< /Length {} >>\nstream\n{stream}endstream",stream.len()),
        format!("<< /Type /XObject /Subtype /Image /Width 192 /Height 64 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /ASCIIHexDecode /Length {} >>\nstream\n{pixels}endstream",pixels.len())
    ];
    let mut pdf = String::from("%PDF-1.4\n");
    let mut index = String::from("xref\n0 6\n0000000000 65535 f \n");
    for (n, obj) in objects.iter().enumerate() {
        writeln!(index, "{:010} 00000 n ", pdf.len()).unwrap();
        writeln!(pdf, "{} 0 obj\n{obj}\nendobj", n + 1).unwrap();
    }
    let start = pdf.len();
    write!(
        pdf,
        "{index}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{start}\n%%EOF\n"
    )
    .unwrap();
    pdf.into_bytes()
}
