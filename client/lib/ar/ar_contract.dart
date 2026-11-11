import 'dart:math' as math;

const productUnitScale = [1.0, 1.0, 1.0];
const triangleBudget =
    100000; // Performance targets; device measurement may revise these.
const textureBudget = 2048;
const packageBudgetBytes = 15 * 1024 * 1024;
const matrixTolerance = 0.000001;

enum PlacementMode { realSizeAr, photo3d, photoPng }

enum ContactSource { reliableSurface, manualHeightReference }

enum PlacementPhase {
  scanning,
  awaitingConfirmation,
  placed,
  trackingLost,
  closed,
}

void requireRigid(List<double> m) {
  if (m.length != 16 || m.any((v) => !v.isFinite)) {
    throw StateError('Invalid transform');
  }
  if ([3, 7, 11].any((i) => m[i].abs() > matrixTolerance) ||
      (m[15] - 1).abs() > matrixTolerance) {
    throw StateError('Projective transform');
  }
  final cols = [m.sublist(0, 3), m.sublist(4, 7), m.sublist(8, 11)];
  for (var i = 0; i < 3; i++) {
    for (var j = 0; j < 3; j++) {
      final dot = List.generate(
        3,
        (k) => cols[i][k] * cols[j][k],
      ).reduce((a, b) => a + b);
      if ((dot - (i == j ? 1 : 0)).abs() > matrixTolerance) {
        throw StateError('Scale/shear detected');
      }
    }
  }
  final a = cols[0], b = cols[1], c = cols[2];
  final determinant =
      a[0] * (b[1] * c[2] - b[2] * c[1]) -
      b[0] * (a[1] * c[2] - a[2] * c[1]) +
      c[0] * (a[1] * b[2] - a[2] * b[1]);
  if ((determinant - 1).abs() > matrixTolerance) {
    throw StateError('Reflection detected');
  }
}

class TransformPolicy {
  static List<double> arScale(
    Iterable<List<double>> ancestors, {
    double pinch = 1,
  }) {
    for (final m in ancestors) {
      requireRigid(m);
    }
    return List.unmodifiable(
      productUnitScale,
    ); // Pinch never mutates cookware geometry.
  }

  static List<double> photoScale(double x, double y, double z) {
    if ([x, y, z].any((v) => !v.isFinite || v <= 0) ||
        (x - y).abs() > 1e-9 ||
        (x - z).abs() > 1e-9) {
      throw ArgumentError('Uniform scale required');
    }
    return [x, x, x];
  }

  static void photoView(PlacementMode mode, double yaw, double pitch) {
    if (mode == PlacementMode.photoPng && (yaw != 0 || pitch != 0)) {
      throw StateError('PNG single view');
    }
  }

  static List<int> exportSize(int w, int h, {int maxEdge = 4096}) {
    if (w <= 0 || h <= 0) throw ArgumentError('Background size required');
    final s = math.min(1.0, maxEdge / math.max(w, h));
    return [(w * s).round(), (h * s).round()];
  }
}

class SurfaceHit {
  final String anchorId;
  final List<double> worldTransform;
  final bool tracking;
  final bool horizontal;
  final bool reliable;
  final bool
  describesPotContact; // Countertop alone does not establish a raised trivet's contact.
  SurfaceHit({
    required this.anchorId,
    required this.worldTransform,
    required this.tracking,
    required this.horizontal,
    required this.reliable,
    required this.describesPotContact,
  });
}

class ContactSelection {
  final SurfaceHit hit;
  final ContactSource source;
  final double heightOffsetMetres;
  ContactSelection(
    this.hit, {
    required this.source,
    this.heightOffsetMetres = 0,
  }) {
    requireRigid(hit.worldTransform);
    if (!hit.tracking ||
        !hit.horizontal ||
        !heightOffsetMetres.isFinite ||
        heightOffsetMetres < 0 ||
        heightOffsetMetres > .2) {
      throw StateError('Tracking unavailable');
    }
    if (source == ContactSource.reliableSurface &&
        (!hit.reliable ||
            !hit.describesPotContact ||
            heightOffsetMetres != 0)) {
      throw StateError('Confirm the actual cookware contact surface');
    }
  }
  String get accuracyLabel => source == ContactSource.manualHeightReference
      ? '手动高度参考，未验证贴合精度'
      : '接触面已确认';
  Map<String, dynamic> toJson() => {
    'anchor_id': hit.anchorId,
    'world_transform': hit.worldTransform,
    'height_offset_m': heightOffsetMetres,
    'source': source.name,
  };
}

abstract interface class ArPort {
  Future<bool> isSupported();
  Future<void> startHorizontalDetection();
  Stream<SurfaceHit> get hits;
  Stream<List<List<double>>> get productTransformChains;
  Future<String> stageCompleteRelease(
    Map<String, dynamic> manifest,
    Map<String, String> localFiles,
  );
  Future<void> commitStagedRelease(String handle, ContactSelection contact);
  Future<void> restoreRelease(String handle, ContactSelection contact);
  Future<void> discardRelease(String handle);
  Future<void> setProductPose(
    List<double> position,
    double yawRadians,
  ); // No scale argument.
  Future<void> releaseCameraAndSession();
}
