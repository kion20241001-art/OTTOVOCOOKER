const blockedUntilReview = {
  'p30_objects',
  'p31_object_cabinet',
  'p32_relationships',
  'relationship_daily_points',
  'relationship_thresholds',
  'visit_matching',
  'object_deletion',
  'daily_meal_stamp',
  'account_deletion',
  'phone_change',
  'p22_swipe',
  'note_images',
  'widgets',
};
const nativeArBuildEnabled = bool.fromEnvironment(
  'NATIVE_AR_DEVICE_VALIDATED',
  defaultValue: false,
);

class FeatureFlags {
  final Map<String, bool> server;
  FeatureFlags(this.server);
  bool enabled(String name) => server[name] == true;
  bool canUseNativeAr() => nativeArBuildEnabled && enabled('ar_device_release');
  // Unknown and omitted features fail closed. Server rechecks every gated operation.
}
