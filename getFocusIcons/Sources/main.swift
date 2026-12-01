import Foundation
import AppKit

private let lightAppearance = NSAppearance(named: .aqua)
private let privateSymbolsBundle = Bundle(path: "/System/Library/CoreServices/CoreGlyphsPrivate.bundle")

private let systemColorMap: [String: NSColor] = [
    "systemBlack": .black,
    "systemBlue": .systemBlue,
    "systemBrown": .systemBrown,
    "systemClear": .clear,
    "systemCyan": .systemCyan,
    "systemGray": .systemGray,
    "systemGreen": .systemGreen,
    "systemIndigo": .systemIndigo,
    "systemMint": .systemMint,
    "systemOrange": .systemOrange,
    "systemPink": .systemPink,
    "systemPurple": .systemPurple,
    "systemRed": .systemRed,
    "systemTeal": .systemTeal,
    "systemWhite": .white,
    "systemYellow": .systemYellow,
]

func getNSColor(from tintColorName: String) -> NSColor {
    // ModeConfigurations.json uses NSColor-style names (e.g. "systemBlueColor"); strip "Color" to match both forms.
    let normalized = tintColorName.hasSuffix("Color")
        ? String(tintColorName.dropLast("Color".count))
        : tintColorName
    return systemColorMap[normalized] ?? .black
}

func loadSymbolImage(named name: String, weight: NSFont.Weight = .regular) -> NSImage? {
    // Prefer Apple's private glyph bundle first: it also carries newer symbols
    // (e.g. "person.lanyardcard.fill") that the public SF Symbols API lacks.
    let baseImage = privateSymbolsBundle?.image(forResource: name)
        ?? NSImage(systemSymbolName: name, accessibilityDescription: nil)
    let config = NSImage.SymbolConfiguration(pointSize: 512, weight: weight)
    return baseImage?.withSymbolConfiguration(config) ?? baseImage
}

// MARK: - SVG rendering

// Private but stable accessor on NSSymbolImageRep that returns the glyph's
// full vector outline. This is the only supported-ish way to get true vector
// data out of an SF Symbol; rendering paths (NSHostingView / NSImage.draw)
// always rasterize.
func symbolOutlinePath(for image: NSImage) -> NSBezierPath? {
    guard let rep = image.representations.first,
          rep.responds(to: Selector(("outlinePath"))) else {
        return nil
    }
    return rep.perform(Selector(("outlinePath")))?.takeUnretainedValue() as? NSBezierPath
}

func svgPathData(from path: NSBezierPath) -> (d: String, bounds: NSRect)? {
    let b = path.bounds
    guard b.width > 0, b.height > 0, b.width.isFinite, b.height.isFinite else {
        return nil
    }
    // outlinePath coordinates are already y-down (SVG-style); no flip needed.
    var d = ""
    for i in 0..<path.elementCount {
        var pts = [NSPoint](repeating: .zero, count: 3)
        let type = path.element(at: i, associatedPoints: &pts)
        switch type {
        case .moveTo:
            d += "M\(fmt(pts[0].x)) \(fmt(pts[0].y))"
        case .lineTo:
            d += "L\(fmt(pts[0].x)) \(fmt(pts[0].y))"
        case .curveTo, .cubicCurveTo:
            d += "C\(fmt(pts[0].x)) \(fmt(pts[0].y)) \(fmt(pts[1].x)) \(fmt(pts[1].y)) \(fmt(pts[2].x)) \(fmt(pts[2].y))"
        case .quadraticCurveTo:
            d += "Q\(fmt(pts[0].x)) \(fmt(pts[0].y)) \(fmt(pts[1].x)) \(fmt(pts[1].y))"
        case .closePath:
            d += "Z"
        @unknown default:
            return nil
        }
        d += " "
    }
    return (d.trimmingCharacters(in: .whitespaces), b)
}

private func fmt(_ v: CGFloat) -> String {
    let s = String(format: "%.3f", v)
    var t = s
    while t.hasSuffix("0") { t.removeLast() }
    if t.hasSuffix(".") { t.removeLast() }
    return t
}

func asSVG(named symbolImageName: String, tint: NSColor, weight: NSFont.Weight = .regular) -> String? {
    guard let image = loadSymbolImage(named: symbolImageName, weight: weight),
          let path = symbolOutlinePath(for: image),
          let (d, b) = svgPathData(from: path) else {
        return nil
    }
    return """
    <svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="\(fmt(b.minX)) \(fmt(b.minY)) \(fmt(b.width)) \(fmt(b.height))" preserveAspectRatio="xMidYMid meet"><path d="\(d)" fill="\(tint.toHex())" fill-rule="nonzero"/></svg>
    """
}

struct Mode: Decodable {
    let name: String
    let tintColorName: String
    let symbolImageName: String
    // In ModeConfigurations.json, visibility == 0 indicates an active/visible Focus mode (1 = hidden template).
    let visibility: Int?
}

struct ModeConfiguration: Decodable {
    let mode: Mode
}

struct DataWrapper: Decodable {
    let modeConfigurations: [String: ModeConfiguration]
}

struct Root: Decodable {
    let data: [DataWrapper]
}

// Compact, machine-oriented schema. File paths are not stored: every glyph is
// deterministically written to <sanitized name>/<weight>.svg next to this file
// (spaces preserved, "/" replaced with "-").
struct ModeOutput: Encodable {
    var name: String
    var symbolImageName: String
    var tintColorName: String
    var tintColorHex: String
    // Rendered weight names, canonical light->heavy order ("<name>/<weight>.svg").
    var weights: [String]
}

let symbolWeights: [(name: String, font: NSFont.Weight)] = [
    ("ultralight", .ultraLight), ("thin", .thin), ("light", .light),
    ("regular", .regular), ("medium", .medium), ("semibold", .semibold),
    ("bold", .bold), ("heavy", .heavy), ("black", .black),
]

let forcedModes: [(name: String, symbolImageName: String, tintColorName: String)] = [
    (name: "Available", symbolImageName: "checkmark", tintColorName: "systemGreenColor"),
    (name: "Unknown", symbolImageName: "moon.fill", tintColorName: "systemYellowColor"),
]

enum RunError: LocalizedError {
    case renderingFailed(String)

    var errorDescription: String? { switch self { case .renderingFailed(let detail): return detail } }
}

func printError(_ message: String) {
    FileHandle.standardError.write(Data((message + "\n").utf8))
}

func run(outputDir: URL) throws {
    let dbURL = FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent("Library/DoNotDisturb/DB/ModeConfigurations.json")
    let rootObject = try JSONDecoder().decode(Root.self, from: Data(contentsOf: dbURL))

    // Render into a temporary directory, then atomically swap it into place so
    // an interrupted run never leaves a partially-updated output behind.
    let tmpDir = URL(fileURLWithPath: outputDir.path + ".tmp")
    try? FileManager.default.removeItem(at: tmpDir)
    try FileManager.default.createDirectory(at: tmpDir, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: tmpDir) }

    func renderMode(named name: String, symbolImageName: String, tintColorName: String) throws -> ModeOutput {
        let tintNSColor = getNSColor(from: tintColorName)
        let fileName = name.replacingOccurrences(of: "/", with: "-")
        let iconDir = tmpDir.appendingPathComponent(fileName, isDirectory: true)
        try FileManager.default.createDirectory(at: iconDir, withIntermediateDirectories: true)

        var weightNames: [String] = []
        for (weightName, fontWeight) in symbolWeights {
            guard let svg = asSVG(named: symbolImageName, tint: tintNSColor, weight: fontWeight) else {
                throw RunError.renderingFailed("\(name) [\(weightName)]: could not extract vector outline for \"\(symbolImageName)\"")
            }
            try Data(svg.utf8).write(to: iconDir.appendingPathComponent("\(weightName).svg"))
            weightNames.append(weightName)
        }

        return ModeOutput(
            name: name,
            symbolImageName: symbolImageName,
            tintColorName: tintColorName,
            tintColorHex: tintNSColor.toHex(in: lightAppearance),
            weights: weightNames
        )
    }

    var output: [ModeOutput] = []
    for dataWrapper in rootObject.data {
        for (_, modeConfiguration) in dataWrapper.modeConfigurations {
            guard (modeConfiguration.mode.visibility ?? 0) == 0 else { continue }
            try output.append(renderMode(named: modeConfiguration.mode.name, symbolImageName: modeConfiguration.mode.symbolImageName, tintColorName: modeConfiguration.mode.tintColorName))
        }
    }

    // Synthetic (forced) icons, added only if no real mode already used the name.
    for forced in forcedModes where !output.contains(where: { $0.name == forced.name }) {
        try output.append(renderMode(named: forced.name, symbolImageName: forced.symbolImageName, tintColorName: forced.tintColorName))
    }

    output.sort { $0.name < $1.name }

    // Minified for machine consumption; .sortedKeys keeps key order deterministic.
    let jsonEncoder = JSONEncoder()
    jsonEncoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
    try jsonEncoder.encode(output).write(to: tmpDir.appendingPathComponent("output.json"))

    // Swap the freshly rendered directory into place.
    if FileManager.default.fileExists(atPath: outputDir.path) {
        try FileManager.default.removeItem(at: outputDir)
    }
    try FileManager.default.moveItem(at: tmpDir, to: outputDir)
}

// MARK: - Entry point

let usage = """
USAGE: getFocusIcons [--output <dir>]

Renders every visible Focus mode (plus forced icons) as tinted, multi-weight
vector SVGs, along with a machine-readable output.json index.

OPTIONS:
  --output, -o <dir>  Output directory (default: ./output)
  -h, --help          Show this help
"""

var outputDir = URL(fileURLWithPath: "output", isDirectory: true, relativeTo: URL(fileURLWithPath: FileManager.default.currentDirectoryPath))
var arguments = Array(CommandLine.arguments.dropFirst())
while let argument = arguments.first {
    arguments.removeFirst()
    switch argument {
    case "--output", "-o":
        guard let value = arguments.first else {
            printError("error: --output requires a directory argument\n\(usage)")
            exit(2)
        }
        arguments.removeFirst()
        outputDir = URL(fileURLWithPath: value, isDirectory: true, relativeTo: URL(fileURLWithPath: FileManager.default.currentDirectoryPath))
    case "--help", "-h":
        print(usage)
        exit(0)
    default:
        printError("error: unknown argument '\(argument)'\n\(usage)")
        exit(2)
    }
}

do {
    try run(outputDir: outputDir)
} catch {
    printError("error: \(error.localizedDescription)")
    exit(1)
}

extension NSColor {
    func toHex(in appearance: NSAppearance? = lightAppearance) -> String {
        var hex = "#FFFFFF"
        let resolve = {
            guard let srgb = self.usingColorSpace(.sRGB) else { return }
            let r = min(255, max(0, Int((srgb.redComponent * 255).rounded())))
            let g = min(255, max(0, Int((srgb.greenComponent * 255).rounded())))
            let b = min(255, max(0, Int((srgb.blueComponent * 255).rounded())))
            hex = String(format: "#%02X%02X%02X", r, g, b)
        }
        if let appearance {
            appearance.performAsCurrentDrawingAppearance(resolve)
        } else {
            resolve()
        }
        return hex
    }
}
