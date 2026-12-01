.PHONY: build run bin clean

build:
	swift build -c release

run: build
	.build/release/getFocusIcons

# Universal (arm64 + x86_64) release binary for the checked-in bin/.
# Built one arch at a time (SwiftPM multi-arch needs Xcode; this works with
# Command Line Tools) and stitched together with lipo.
# Re-run this and commit the result whenever the code changes.
bin:
	mkdir -p bin
	swift build -c release --arch x86_64 --scratch-path .build-x86_64
	swift build -c release --arch arm64 --scratch-path .build-arm64
	lipo -create .build-x86_64/release/getFocusIcons .build-arm64/release/getFocusIcons -output bin/getFocusIcons
	codesign --force --sign - bin/getFocusIcons
	rm -rf .build-x86_64 .build-arm64

clean:
	swift package clean
	rm -rf .build output output.tmp
