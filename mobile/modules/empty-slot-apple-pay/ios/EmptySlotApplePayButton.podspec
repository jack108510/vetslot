Pod::Spec.new do |s|
  s.name = 'EmptySlotApplePayButton'
  s.version = '1.0.0'
  s.summary = 'System Apple Pay button for EmptySlot'
  s.description = s.summary
  s.license = { :type => 'MIT' }
  s.author = 'EmptySlot'
  s.homepage = 'https://emptyslot.ca'
  s.platforms = { :ios => '17.1' }
  s.source = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.{h,m,mm,swift}'
  s.frameworks = 'PassKit'
  s.swift_version = '5.9'
end
