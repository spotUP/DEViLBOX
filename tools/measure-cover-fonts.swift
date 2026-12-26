// Glyph widths for the cover designer's font table (src/components/dialogs/coverDesigner/coverFonts.ts).
// Usage: swift tools/measure-cover-fonts.swift public/fonts/<file>:<weight> ...
// Prints per file the advance widths of ASCII 32..126 in 1/1000 em: one number when all are equal, else the list.
// A variable font is measured at the given weight. macOS only (CoreText reads woff2).
import CoreText
import Foundation
for arg in CommandLine.arguments.dropFirst() {
  let parts = arg.split(separator: ":")
  let path = String(parts[0]), weight = parts.count > 1 ? Double(parts[1]) ?? 400 : 400
  guard let descs = CTFontManagerCreateFontDescriptorsFromURL(URL(fileURLWithPath: path) as CFURL) as? [CTFontDescriptor], let d = descs.first else { print("\(path) ERR"); continue }
  var font = CTFontCreateWithFontDescriptor(d, 1000, nil)
  let wght = 0x77676874
  if let axes = CTFontCopyVariationAxes(font) as? [[CFString: Any]], axes.contains(where: { ($0[kCTFontVariationAxisIdentifierKey] as? Int) == wght }) {
    let v = CTFontDescriptorCreateWithAttributes([kCTFontVariationAttribute: [wght: weight]] as CFDictionary)
    font = CTFontCreateCopyWithAttributes(font, 1000, nil, v)
  }
  var out: [Int] = []
  for code in 32...126 {
    var ch = [UniChar(code)]; var g = [CGGlyph(0)]; var adv = CGSize.zero
    let ok = CTFontGetGlyphsForCharacters(font, &ch, &g, 1)
    CTFontGetAdvancesForGlyphs(font, .horizontal, g, &adv, 1)
    out.append(ok ? Int(adv.width.rounded()) : -1)
  }
  // A missing glyph is as wide as the widest one, so the text still fits.
  let widest = out.max() ?? 1000
  let full = out.map { $0 < 0 ? widest : $0 }
  let text = Set(full).count == 1 ? String(full[0]) : "'" + full.map(String.init).joined(separator: " ") + "'"
  print("\((path as NSString).lastPathComponent)\t\(out.filter { $0 < 0 }.count) missing\t\(text)")
}
