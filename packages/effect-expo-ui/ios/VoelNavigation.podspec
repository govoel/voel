Pod::Spec.new do |s|
  s.name = 'VoelNavigation'
  s.version = '0.0.0'
  s.summary = 'Native navigation for Voel Effect and Expo UI'
  s.description = s.summary
  s.license = { :type => 'MIT' }
  s.author = 'Voel'
  s.homepage = 'https://github.com/govoel/voel'
  s.platforms = { :ios => '16.4' }
  s.swift_version = '6.0'
  s.source = { :git => 'https://github.com/govoel/voel.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.{swift,h,m,mm}'
end
