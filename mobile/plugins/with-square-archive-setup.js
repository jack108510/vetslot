const { withPodfile } = require('expo/config-plugins');

// Square's Expo plugin creates its setup phase before CocoaPods adds the embed
// phase. That ordering leaves nested frameworks and an unsigned setup script
// in store archives. Move setup after integration, when both phases exist.
module.exports = function withSquareArchiveSetup(config) {
  return withPodfile(config, mod => {
    const marker = '# EmptySlot: Square setup must run after embedding frameworks';
    if (mod.modResults.contents.includes(marker)) return mod;
    mod.modResults.contents += `\n${marker}
post_integrate do |installer|
  installer.aggregate_targets.map(&:user_project).compact.uniq.each do |project|
    project.native_targets.each do |target|
      phase = target.shell_script_build_phases.find { |p| p.name == '[CP] Square In-App Payments SDK Setup' }
      next unless phase
      target.build_phases.delete(phase)
      target.build_phases << phase
      phase.always_out_of_date = '1'
    end
    project.save
  end
end
`;
    return mod;
  });
};
