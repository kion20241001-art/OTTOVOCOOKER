import 'dart:async';
import 'package:flutter/services.dart';
import 'ar_contract.dart';

// These channel names define OUR adapter contract, not an API claimed to exist in the old module.
// Missing native implementation fails closed. Do not register a fake successful native handler.
class LegacyNativeArPort implements ArPort {
  final MethodChannel methods;
  final EventChannel surfaceEvents;
  final EventChannel transformEvents;
  LegacyNativeArPort({
    int? viewId,
    MethodChannel? methods,
    EventChannel? surfaceEvents,
    EventChannel? transformEvents,
  }) : methods = methods ?? MethodChannel(_prefix(viewId)),
       surfaceEvents =
           surfaceEvents ?? EventChannel('${_prefix(viewId)}/surfaces'),
       transformEvents =
           transformEvents ?? EventChannel('${_prefix(viewId)}/transforms');
  static String _prefix(int? id) =>
      id == null ? 'ottovo/legacy_ar' : 'ottovo/legacy_ar/$id';
  Future<bool> prepareSession() async =>
      await methods.invokeMethod<bool>('prepareSession') ?? false;
  @override
  Future<bool> isSupported() async {
    try {
      return await methods.invokeMethod<bool>('capability') ?? false;
    } on MissingPluginException {
      return false;
    }
  }

  @override
  Future<void> startHorizontalDetection() =>
      methods.invokeMethod<void>('scanHorizontalPlanes');
  @override
  Stream<SurfaceHit> get hits =>
      surfaceEvents.receiveBroadcastStream().map((raw) {
        final j = Map<String, dynamic>.from(raw as Map);
        return SurfaceHit(
          anchorId: j['anchor_id'],
          worldTransform: (j['world_transform'] as List)
              .map((v) => (v as num).toDouble())
              .toList(),
          tracking: j['tracking'] == true,
          horizontal: j['horizontal'] == true,
          reliable: j['reliable'] == true,
          describesPotContact: j['describes_pot_contact'] == true,
        );
      });
  @override
  Stream<List<List<double>>> get productTransformChains =>
      transformEvents.receiveBroadcastStream().map(
        (raw) => (raw as List)
            .map((m) => (m as List).map((v) => (v as num).toDouble()).toList())
            .toList(),
      );
  @override
  Future<String> stageCompleteRelease(
    Map<String, dynamic> manifest,
    Map<String, String> localFiles,
  ) async {
    final handle = await methods.invokeMethod<String>('stageCompleteRelease', {
      'manifest': manifest,
      'files': localFiles,
      'auto_normalize': false,
      'product_scale': productUnitScale,
      'enable_pinch': false,
    });
    if (handle == null || handle.isEmpty) {
      throw StateError('Native loader unavailable');
    }
    return handle;
  }

  @override
  Future<void> commitStagedRelease(String handle, ContactSelection contact) =>
      methods.invokeMethod<void>('commitStagedRelease', {
        'handle': handle,
        'contact': contact.toJson(),
      });
  @override
  Future<void> restoreRelease(String handle, ContactSelection contact) =>
      methods.invokeMethod<void>('restoreRelease', {
        'handle': handle,
        'contact': contact.toJson(),
      });
  @override
  Future<void> discardRelease(String handle) =>
      methods.invokeMethod<void>('discardRelease', {'handle': handle});
  @override
  Future<void> setProductPose(List<double> position, double yawRadians) =>
      methods.invokeMethod<void>('setProductPose', {
        'position': position,
        'yaw_radians': yawRadians,
      });
  @override
  Future<void> releaseCameraAndSession() async {
    try {
      await methods.invokeMethod<void>('disposeSessionAndCamera');
    } on MissingPluginException {
      /* Native lifecycle already released this view. */
    }
  }
}
