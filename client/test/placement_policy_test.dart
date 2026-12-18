import 'package:flutter_test/flutter_test.dart';
import 'package:ottovocooker_client/ar/ar_contract.dart';
import 'package:ottovocooker_client/routing/flow_args.dart';

void main() {
  final identity = <double>[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  test('A06 pinch never changes cookware scale and scaled ancestors fail', () {
    for (final pinch in [.1, 1.0, 10.0]) {
      expect(TransformPolicy.arScale([identity], pinch: pinch), [1, 1, 1]);
    }
    final scaled = List<double>.from(identity)..[0] = 2;
    expect(() => TransformPolicy.arScale([scaled]), throwsStateError);
  });
  test('A07 uniform photo transform and PNG viewing angle', () {
    expect(() => TransformPolicy.photoScale(1, 2, 1), throwsArgumentError);
    expect(
      () => TransformPolicy.photoView(PlacementMode.photoPng, .1, 0),
      throwsStateError,
    );
    expect(TransformPolicy.exportSize(6000, 4000), [4096, 2731]);
  });
  test('Return whitelist rejects external URL and keeps NFC an action', () {
    expect(
      () => FlowArgs(
        originPage: 'P05',
        originEntityId: null,
        flowId: 'flow',
        returnTarget: 'https://evil.invalid',
        draftId: null,
        flowRoot: 'P05',
      ),
      throwsArgumentError,
    );
    expect(rootTabs, ['P05', 'P08', 'NFC_ACTION', 'P18', 'P19']);
    expect(SameStyleNavigation.closeTarget, 'P02');
    expect(SameStyleNavigation.acknowledgeTarget, 'P06');
  });
  test('Countertop does not automatically establish raised pot contact', () {
    final hit = SurfaceHit(
      anchorId: 'counter',
      worldTransform: identity,
      tracking: true,
      horizontal: true,
      reliable: true,
      describesPotContact: false,
    );
    expect(
      () => ContactSelection(hit, source: ContactSource.reliableSurface),
      throwsStateError,
    );
    expect(
      ContactSelection(
        hit,
        source: ContactSource.manualHeightReference,
        heightOffsetMetres: .04,
      ).accuracyLabel,
      contains('手动'),
    );
  });
}
