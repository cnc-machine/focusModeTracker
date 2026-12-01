// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "getFocusIcons",
    platforms: [
        .macOS(.v13)
    ],
    targets: [
        .executableTarget(name: "getFocusIcons")
    ]
)
