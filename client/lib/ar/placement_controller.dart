import 'dart:async';
import 'ar_contract.dart';

class PlacementController {
  final ArPort port;
  PlacementPhase phase = PlacementPhase.scanning;
  ContactSelection? contact;
  String? selectedSku;
  String? activeHandle;
  StreamSubscription<SurfaceHit>? _hits;
  StreamSubscription<List<List<double>>>? _transforms;
  bool _switching = false;
  bool _closed = false;
  SurfaceHit? _latestHit;
  PlacementController(this.port);

  Future<void> start() async {
    if (!await port.isSupported()) throw StateError('Use photo mode');
    if (_closed) return;
    _hits = port.hits.listen(
      (hit) {
        _latestHit = hit;
        if (!hit.tracking) {
          phase = PlacementPhase.trackingLost;
          contact = null;
        } else if (phase != PlacementPhase.placed ||
            contact?.hit.anchorId != hit.anchorId) {
          phase = PlacementPhase.awaitingConfirmation;
        }
      },
      onError: (_) {
        phase = PlacementPhase.trackingLost;
        contact = null;
        unawaited(close());
      },
    );
    _transforms = port.productTransformChains.listen(
      (chain) {
        try {
          TransformPolicy.arScale(chain);
        } catch (_) {
          phase = PlacementPhase.trackingLost;
          contact = null;
          unawaited(close());
        }
      },
      onError: (_) {
        phase = PlacementPhase.trackingLost;
        contact = null;
        unawaited(close());
      },
    );
    await port.startHorizontalDetection();
  }

  void confirmContact(
    ContactSelection candidate, {
    required bool userConfirmed,
  }) {
    if (!userConfirmed ||
        _latestHit?.tracking != true ||
        _latestHit?.anchorId != candidate.hit.anchorId ||
        !candidate.hit.tracking ||
        phase == PlacementPhase.closed) {
      throw StateError('Contact confirmation required');
    }
    contact = candidate;
  }

  bool get canEnterP27 =>
      contact != null && phase == PlacementPhase.awaitingConfirmation;

  Future<void> switchSku(
    String sku,
    Map<String, dynamic> completeManifest,
    Map<String, String> files,
  ) async {
    if (_closed || _switching || contact == null) {
      throw StateError('Placement not ready');
    }
    _switching = true;
    final old = activeHandle;
    final oldSku = selectedSku;
    String? candidate;
    try {
      candidate = await port.stageCompleteRelease(completeManifest, files);
      if (_closed || contact == null) throw StateError('Tracking interrupted');
      await port.commitStagedRelease(candidate, contact!);
      if (_closed || contact == null) {
        throw StateError('Session closed during asset swap');
      }
      activeHandle = candidate;
      selectedSku = sku;
      phase = PlacementPhase.placed;
    } catch (_) {
      try {
        if (old != null && contact != null && !_closed) {
          await port.restoreRelease(old, contact!);
        }
        activeHandle = old;
        selectedSku = oldSku;
      } catch (_) {
        await close();
      }
      if (candidate != null) {
        try {
          await port.discardRelease(candidate);
        } catch (_) {
          await close();
        }
      }
      rethrow;
    } finally {
      _switching = false;
    }
    // Cleanup is after the swap transaction. Disposal failure must not roll back a successful SKU.
    if (old != null) {
      try {
        await port.discardRelease(old);
      } catch (_) {
        /* Session close releases remaining staged resources. */
      }
    }
  }

  Future<void> close() async {
    if (_closed) return;
    _closed = true;
    phase = PlacementPhase.closed;
    contact = null;
    try {
      await _hits?.cancel();
      await _transforms?.cancel();
    } finally {
      await port.releaseCameraAndSession();
    }
  }
  // Page close, app background, permission revocation and AR error must all await close().
  // Task submission state is independent: leaving camera never cancels an accepted server task.
}
