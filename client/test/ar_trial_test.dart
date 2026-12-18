import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ottovocooker_client/ar/ar_contract.dart';
import 'package:ottovocooker_client/ar/ar_trial_page.dart';
import 'package:ottovocooker_client/ar/legacy_native_port.dart';
import 'package:ottovocooker_client/ar/placement_controller.dart';

const identity = <double>[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
SurfaceHit hit(String id, {bool tracking = true}) => SurfaceHit(
  anchorId: id,
  worldTransform: identity,
  tracking: tracking,
  horizontal: true,
  reliable: false,
  describesPotContact: false,
);

class TestAr implements ArPort {
  final events = StreamController<SurfaceHit>.broadcast(sync: true);
  final poses = StreamController<List<List<double>>>.broadcast(sync: true);
  int closed = 0, commits = 0, stages = 0;
  bool fail = false;
  List<double>? lastPosition;
  @override
  Future<bool> isSupported() async => true;
  @override
  Stream<SurfaceHit> get hits => events.stream;
  @override
  Stream<List<List<double>>> get productTransformChains => poses.stream;
  @override
  Future<void> startHorizontalDetection() async {}
  @override
  Future<String> stageCompleteRelease(
    Map<String, dynamic> manifest,
    Map<String, String> files,
  ) async => 'asset-${++stages}';
  @override
  Future<void> commitStagedRelease(
    String handle,
    ContactSelection contact,
  ) async {
    if (fail) throw StateError('load failure');
    commits++;
  }

  @override
  Future<void> restoreRelease(String handle, ContactSelection contact) async {}
  @override
  Future<void> discardRelease(String handle) async {}
  @override
  Future<void> setProductPose(List<double> position, double yawRadians) async {
    lastPosition = position;
  }

  @override
  Future<void> releaseCameraAndSession() async {
    closed++;
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  test(
    'view channels are isolated and lifecycle close is idempotent',
    () async {
      final messenger =
          TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
      final calls = <String>[];
      for (final id in [7, 8]) {
        messenger.setMockMethodCallHandler(
          MethodChannel('ottovo/legacy_ar/$id'),
          (call) async {
            calls.add('$id:${call.method}');
            return true;
          },
        );
      }
      await LegacyNativeArPort(viewId: 7).releaseCameraAndSession();
      expect(calls, ['7:disposeSessionAndCamera']);
      for (final id in [7, 8]) {
        messenger.setMockMethodCallHandler(
          MethodChannel('ottovo/legacy_ar/$id'),
          null,
        );
      }
      await LegacyNativeArPort(viewId: 7).releaseCameraAndSession();
    },
  );
  test(
    'confirmation needs a real current hit, loss invalidates it, swap failure retains old asset',
    () async {
      final port = TestAr(), controller = PlacementController(TestAr());
      await controller.close();
      await controller.start();
      expect(controller.phase, PlacementPhase.closed);
      final c = PlacementController(port);
      await c.start();
      final selection = ContactSelection(
        hit('a'),
        source: ContactSource.manualHeightReference,
      );
      expect(
        () => c.confirmContact(selection, userConfirmed: true),
        throwsStateError,
      );
      port.events.add(hit('a'));
      c.confirmContact(selection, userConfirmed: true);
      await c.switchSku('pot', {'sample_id': 'pot'}, {});
      port.fail = true;
      await expectLater(
        c.switchSku('zhazha', {'sample_id': 'zhazha'}, {}),
        throwsStateError,
      );
      expect(c.selectedSku, 'pot');
      expect(c.activeHandle, 'asset-1');
      port.events.add(hit('a', tracking: false));
      expect(c.contact, isNull);
      await expectLater(c.switchSku('pot', {}, {}), throwsStateError);
      await c.close();
      await c.close();
      expect(port.closed, 1);
      await port.events.close();
      await port.poses.close();
    },
  );
  testWidgets('permission denial stays out of the camera and back returns', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => Scaffold(
            body: TextButton(
              onPressed: () => Navigator.push(
                context,
                MaterialPageRoute<void>(
                  builder: (_) => ArTrialPage(prepare: () async => false),
                ),
              ),
              child: const Text('open'),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('开启相机并扫描'));
    await tester.pumpAndSettle();
    expect(find.textContaining('相机权限不可用'), findsOneWidget);
    await tester.tap(find.byType(BackButton));
    await tester.pumpAndSettle();
    expect(find.text('open'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
  testWidgets('manual confirmation, placement, background close and restart', (
    tester,
  ) async {
    final port = TestAr();
    var createdOnce = false;
    await tester.pumpWidget(
      MaterialApp(
        home: ArTrialPage(
          prepare: () async => true,
          portFactory: (_) => port,
          viewBuilder: (created) => Builder(
            builder: (context) {
              if (!createdOnce) {
                createdOnce = true;
                WidgetsBinding.instance.addPostFrameCallback((_) {
                  created(1);
                });
              }
              return const SizedBox.expand();
            },
          ),
        ),
      ),
    );
    await tester.tap(find.text('开启相机并扫描'));
    await tester.pumpAndSettle();
    final button = find.widgetWithText(FilledButton, '确认并放置');
    expect(tester.widget<FilledButton>(button).onPressed, isNull);
    port.events.add(hit('a'));
    await tester.pump();
    await tester.tap(find.byType(CheckboxListTile));
    await tester.pump();
    await tester.ensureVisible(button);
    await tester.tap(button);
    await tester.pumpAndSettle();
    expect(port.commits, 1);
    // Editing a draft height must not move the model through the rotation control.
    tester.widget<Slider>(find.byType(Slider).first).onChanged!(100);
    await tester.pump();
    tester.widget<Slider>(find.byType(Slider).last).onChangeEnd!(.5);
    await tester.pumpAndSettle();
    expect(port.lastPosition, [0, 0, 0]);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 20)),
    );
    await tester.pumpAndSettle();
    expect(port.closed, 1);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(find.text('开启相机并扫描'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    await tester.pumpAndSettle();
    expect(port.closed, 1);
    expect(tester.takeException(), isNull);
    await port.events.close();
    await port.poses.close();
  });
  testWidgets('short landscape and large text keep camera action reachable', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(844, 390);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(
      MaterialApp(
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(
            context,
          ).copyWith(textScaler: const TextScaler.linear(2)),
          child: child!,
        ),
        home: ArTrialPage(prepare: () async => false),
      ),
    );
    await tester.ensureVisible(find.text('开启相机并扫描'));
    await tester.tap(find.text('开启相机并扫描'));
    await tester.pumpAndSettle();
    expect(find.textContaining('相机权限不可用'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
  testWidgets('late permission result cannot reopen a route after back', (
    tester,
  ) async {
    final permission = Completer<bool>();
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => Scaffold(
            body: TextButton(
              onPressed: () => Navigator.push(
                context,
                MaterialPageRoute<void>(
                  builder: (_) => ArTrialPage(prepare: () => permission.future),
                ),
              ),
              child: const Text('open'),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('开启相机并扫描'));
    await tester.pump();
    await tester.tap(find.byType(BackButton));
    await tester.pumpAndSettle();
    permission.complete(true);
    await tester.pumpAndSettle();
    expect(find.text('open'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
