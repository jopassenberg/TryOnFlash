// Stencit Scan: macht aus Handyfotos von Dokumenten saubere PDF-Kopien.
//   Dokument finden (Vision) → gerade rücken (Perspektive) → Schatten, Knicke und ungleiches Licht ausgleichen
//   → Kontrast wie bei einer Kopie → leicht schärfen → PDF (A4, JPEG-komprimiert, gut lesbar).
//
// Aufruf:
//   swift tools/scan/scan.swift --out "Ziel.pdf" [--gray] [--card] [--title "Titel"] foto1.jpg foto2.jpg …
//     --gray   Schwarz-Weiß wie ein Kopierer (für reine Textdokumente)
//     --card   Ausweis/Karte: alle Bilder in Originalgröße (85,6 × 54 mm) untereinander auf eine A4-Seite
// Ohne Flags: Farbe, jedes Foto wird eine A4-Seite.
// Gedrehte Fotos: Grad im Uhrzeigersinn an den Namen hängen, z. B. foto3.jpg@90 (auch @180, @270).
import Foundation
import CoreImage
import CoreImage.CIFilterBuiltins
import Vision
import ImageIO
import UniformTypeIdentifiers

var args = Array(CommandLine.arguments.dropFirst())
func flag(_ n: String) -> Bool { if let i = args.firstIndex(of: n) { args.remove(at: i); return true }; return false }
func value(_ n: String) -> String? { if let i = args.firstIndex(of: n), i + 1 < args.count { let v = args[i + 1]; args.removeSubrange(i...i + 1); return v }; return nil }
let gray = flag("--gray"), card = flag("--card")
guard let out = value("--out") else { print("Fehlt: --out Ziel.pdf"); exit(1) }
let title = value("--title") ?? URL(fileURLWithPath: out).deletingPathExtension().lastPathComponent
let inputs = args
guard !inputs.isEmpty else { print("Keine Bilder angegeben"); exit(1) }
let ctx = CIContext(options: [.workingColorSpace: CGColorSpace(name: CGColorSpace.sRGB)!])

// 1 · Dokument im Foto finden: Vision-Dokumenterkennung, sonst größtes Rechteck, sonst ganzes Bild
func quad(_ img: CIImage) -> (CGPoint, CGPoint, CGPoint, CGPoint)? {
  let e = img.extent, h = VNImageRequestHandler(ciImage: img, options: [:])
  func px(_ p: CGPoint) -> CGPoint { CGPoint(x: e.minX + p.x * e.width, y: e.minY + p.y * e.height) }
  let doc = VNDetectDocumentSegmentationRequest()
  if (try? h.perform([doc])) != nil, let r = doc.results?.first, r.confidence > 0.5 {
    return (px(r.topLeft), px(r.topRight), px(r.bottomLeft), px(r.bottomRight)) }
  let rect = VNDetectRectanglesRequest(); rect.maximumObservations = 1; rect.minimumConfidence = 0.5; rect.minimumAspectRatio = 0.2; rect.minimumSize = 0.25
  if (try? h.perform([rect])) != nil, let r = rect.results?.first { return (px(r.topLeft), px(r.topRight), px(r.bottomLeft), px(r.bottomRight)) }
  return nil
}

// 2 · gerade rücken, 3 · Licht ausgleichen, 4 · Kontrast, 5 · schärfen
func clean(_ arg: String) -> CIImage? {
  let parts = arg.split(separator: "@", omittingEmptySubsequences: false), rot = parts.count > 1 ? Int(parts.last!) ?? 0 : 0
  let url = URL(fileURLWithPath: rot != 0 ? parts.dropLast().joined(separator: "@") : arg)
  guard var img = CIImage(contentsOf: url, options: [.applyOrientationProperty: true]) else { print("Nicht lesbar: \(url.path)"); return nil }
  if rot != 0 { img = img.transformed(by: CGAffineTransform(rotationAngle: -CGFloat(rot) * .pi / 180)) }
  img = img.transformed(by: CGAffineTransform(translationX: -img.extent.minX, y: -img.extent.minY))
  if let q = quad(img) {
    let f = CIFilter.perspectiveCorrection(); f.inputImage = img
    f.topLeft = q.0; f.topRight = q.1; f.bottomLeft = q.2; f.bottomRight = q.3
    if let o = f.outputImage { img = o.transformed(by: CGAffineTransform(translationX: -o.extent.minX, y: -o.extent.minY)) }
  } else { print("Kein Dokumentrand gefunden, nehme das ganze Bild: \(url.lastPathComponent)") }
  // Rand 1,2 % abschneiden: keine dunklen Kanten vom Tisch
  let r0 = img.extent, inset = max(r0.width, r0.height) * 0.012
  img = img.cropped(to: r0.insetBy(dx: inset, dy: inset)); img = img.transformed(by: CGAffineTransform(translationX: -img.extent.minX, y: -img.extent.minY))
  let e = img.extent, s = max(e.width, e.height)
  // Papierhelligkeit an jeder Stelle schätzen: Schrift wegfiltern (Maximum), dann weich zeichnen. Bild ÷ Papier = weißes Papier,
  // Schatten, Knicke und Verläufe verschwinden, Schrift und Farben bleiben.
  // klein rechnen (≈ 360 px), dort großzügig Maximum (≈ 5 %), damit auch Stempel, Logos und Fotos als „Papier“ überdeckt werden
  let k = 360 / s, small = img.transformed(by: CGAffineTransform(scaleX: k, y: k))
  let maxf = CIFilter.morphologyMaximum(); maxf.inputImage = small.clampedToExtent(); maxf.radius = 18
  let blur = CIFilter.gaussianBlur(); blur.inputImage = maxf.outputImage!; blur.radius = 14
  let bg = blur.outputImage!.transformed(by: CGAffineTransform(scaleX: 1 / k, y: 1 / k)).cropped(to: e)
  let div = CIFilter.divideBlendMode(); div.inputImage = bg; div.backgroundImage = img // Ergebnis = Hintergrund(Foto) ÷ Eingabe(Papier)
  var flat = div.outputImage!.cropped(to: e)
  if gray { let m = CIFilter.photoEffectMono(); m.inputImage = flat; flat = m.outputImage! }
  // Kontrast wie eine Kopie: Papier sauber weiß, Schrift satt dunkel, Mitten leicht angehoben
  let tc = CIFilter.toneCurve(); tc.inputImage = flat
  tc.point0 = CGPoint(x: 0, y: 0); tc.point1 = CGPoint(x: 0.35, y: 0.08); tc.point2 = CGPoint(x: 0.7, y: 0.52); tc.point3 = CGPoint(x: 0.93, y: 1); tc.point4 = CGPoint(x: 1, y: 1)
  let cc = CIFilter.colorControls(); cc.inputImage = tc.outputImage; cc.saturation = gray ? 0 : 0.96; cc.contrast = 1.04
  let sh = CIFilter.sharpenLuminance(); sh.inputImage = cc.outputImage; sh.sharpness = 0.35; sh.radius = Float(max(1.2, s / 2400))
  return sh.outputImage!.cropped(to: e)
}

func jpeg(_ img: CIImage, maxSide: CGFloat) -> CGImage? {
  let e = img.extent, k = min(1, maxSide / max(e.width, e.height))
  let scaled = img.transformed(by: CGAffineTransform(scaleX: k, y: k))
  guard let cg = ctx.createCGImage(scaled, from: scaled.extent, format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!) else { return nil }
  let data = NSMutableData()
  guard let dst = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
  CGImageDestinationAddImage(dst, cg, [kCGImageDestinationLossyCompressionQuality: 0.82] as CFDictionary); CGImageDestinationFinalize(dst)
  guard let src = CGImageSourceCreateWithData(data, nil) else { return nil }
  return CGImageSourceCreateImageAtIndex(src, 0, nil) // aus JPEG: wird im PDF als JPEG gespeichert (klein)
}

let A4 = CGRect(x: 0, y: 0, width: 595.28, height: 841.89), mm = 72 / 25.4
var box = A4
guard let pdf = CGContext(URL(fileURLWithPath: out) as CFURL, mediaBox: &box, [kCGPDFContextTitle: title, kCGPDFContextCreator: "Stencit Scan"] as CFDictionary) else { print("PDF nicht anlegbar"); exit(1) }
let pages = inputs.compactMap { clean($0) }
if card { // Ausweis/Karte: Originalgröße, untereinander mit Abstand, mittig auf A4
  pdf.beginPDFPage(nil); pdf.setFillColor(CGColor(gray: 1, alpha: 1)); pdf.fill(A4)
  let w = 85.6 * mm, gap = 12 * mm, items = pages.compactMap { jpeg($0, maxSide: 1400) }
  let heights = items.map { w * CGFloat($0.height) / CGFloat($0.width) }, total = heights.reduce(0, +) + gap * CGFloat(max(0, items.count - 1))
  var y = (A4.height + total) / 2
  for (i, cg) in items.enumerated() { y -= heights[i]; pdf.draw(cg, in: CGRect(x: (A4.width - w) / 2, y: y, width: w, height: heights[i])); y -= gap }
  pdf.endPDFPage()
} else {
  for img in pages {
    guard let cg = jpeg(img, maxSide: 2480) else { continue } // ca. 300 dpi bei A4
    pdf.beginPDFPage(nil); pdf.setFillColor(CGColor(gray: 1, alpha: 1)); pdf.fill(A4)
    let ar = CGFloat(cg.width) / CGFloat(cg.height), a4ar = A4.width / A4.height
    var r: CGRect
    if abs(ar - a4ar) / a4ar < 0.09 { r = A4 } // fast A4: ganze Seite
    else { let m = 28.0, aw = A4.width - 2 * m, ah = A4.height - 2 * m; let w = min(aw, ah * ar), h = w / ar; r = CGRect(x: (A4.width - w) / 2, y: A4.height - m - h, width: w, height: h) }
    pdf.draw(cg, in: r); pdf.endPDFPage()
  }
}
pdf.closePDF()
print("Fertig: \(out) (\(pages.count) Bild\(pages.count == 1 ? "" : "er"))")
