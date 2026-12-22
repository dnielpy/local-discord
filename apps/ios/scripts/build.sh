#!/bin/sh
set -e
cd "$(dirname "$0")/.."
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
npx cap sync ios
xcodebuild -quiet -project native/App/App.xcodeproj -target App -configuration Release -sdk iphoneos \
  SYMROOT="$PWD/build" OBJROOT="$PWD/build/obj" "$@" build
