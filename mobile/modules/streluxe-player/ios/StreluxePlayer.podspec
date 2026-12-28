# mpv, FFmpeg and the libraries they need, built by MPVKit under the LGPL.
system('sh', File.join(__dir__, 'fetch-frameworks.sh')) or raise 'The mpv frameworks could not be downloaded.'

Pod::Spec.new do |s|
  s.name = 'StreluxePlayer'
  s.version = '0.1.0'
  s.summary = 'A video player built on mpv, with Picture in Picture'
  s.description = s.summary
  s.license = { type: 'LGPL-3.0-or-later' }
  s.author = 'Streluxe'
  s.homepage = 'https://github.com/gccody/streluxe'
  s.source = { git: 'https://github.com/gccody/streluxe.git' }
  s.platforms = { ios: '16.4' }
  s.swift_version = '5.9'
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift'
  s.resource_bundles = { 'StreluxePlayer' => ['cacert.pem'] }

  s.vendored_frameworks = 'Frameworks/*.xcframework'
  s.frameworks = %w[AVFoundation AVKit AudioToolbox CoreAudio CoreFoundation CoreGraphics CoreMedia CoreText CoreVideo IOSurface MediaPlayer Metal QuartzCore VideoToolbox]
  s.libraries = %w[bz2 iconv expat resolv xml2 z c++]
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
    'OTHER_LDFLAGS' => '$(inherited) -ObjC',
  }
end
