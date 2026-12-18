import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:video_player_platform_interface/video_player_platform_interface.dart';
import 'package:ottovocooker_client/life/scene_api.dart';
import 'package:ottovocooker_client/life/scene_player.dart';

class TestVideos extends VideoPlayerPlatform {
  int count = 0;
  final playing = <int>{}, disposed = <int>{};
  final volumes = <int, double>{};
  final events = <int, StreamController<VideoEvent>>{};
  @override
  Future<void> init() async {}
  @override
  Future<int?> createWithOptions(VideoCreationOptions options) async {
    final id = count++;
    events[id] = StreamController<VideoEvent>.broadcast();
    return id;
  }

  @override
  Stream<VideoEvent> videoEventsFor(int id) {
    scheduleMicrotask(
      () => events[id]!.add(
        VideoEvent(
          eventType: VideoEventType.initialized,
          duration: const Duration(seconds: 12),
          size: const Size(270, 480),
        ),
      ),
    );
    return events[id]!.stream;
  }

  @override
  Future<void> dispose(int id) async {
    disposed.add(id);
    playing.remove(id);
    await events.remove(id)?.close();
  }

  @override
  Future<void> setLooping(int id, bool loop) async {}
  @override
  Future<void> play(int id) async {
    playing.add(id);
  }

  @override
  Future<void> pause(int id) async {
    playing.remove(id);
  }

  @override
  Future<void> setVolume(int id, double value) async {
    volumes[id] = value;
  }

  @override
  Future<void> seekTo(int id, Duration position) async {}
  @override
  Future<void> setPlaybackSpeed(int id, double speed) async {}
  @override
  Future<Duration> getPosition(int id) async => Duration.zero;
  @override
  Widget buildViewWithOptions(VideoViewOptions options) =>
      const ColoredBox(color: Colors.green);
}

SceneClip clip(int version, {int? expires}) => SceneClip({
  'id': '00000000-0000-4000-8000-000000000001',
  'version': version,
  'title': '厨房',
  'caption': '',
  'video_url':
      '/life-scenes/00000000-0000-4000-8000-000000000001/video?signature=test${expires == null ? '' : '&expires=$expires'}',
  'poster_url':
      '/life-scenes/00000000-0000-4000-8000-000000000001/poster?signature=test',
  'moments': [],
}, Uri.parse('https://api.ottovo.test'));

void main() {
  testWidgets(
    'signed media rotates before expiry without reloading every poll',
    (tester) async {
      final previous = VideoPlayerPlatform.instance, fake = TestVideos();
      VideoPlayerPlatform.instance = fake;
      addTearDown(() => VideoPlayerPlatform.instance = previous);
      final current = ValueNotifier(clip(1, expires: 1000));
      await tester.pumpWidget(
        MaterialApp(
          home: ValueListenableBuilder(
            valueListenable: current,
            builder: (_, scene, _) => ScenePlayer(clip: scene),
          ),
        ),
      );
      await tester.pumpAndSettle();
      current.value = clip(1, expires: 1100);
      await tester.pumpAndSettle();
      expect(fake.count, 1);
      current.value = clip(1, expires: 1240);
      await tester.pumpAndSettle();
      await tester.runAsync(() => Future<void>.delayed(Duration.zero));
      await tester.pumpAndSettle();
      expect(fake.count, 2);
      expect(fake.disposed, contains(0));
      await tester.pumpWidget(const SizedBox());
      await tester.runAsync(() => Future<void>.delayed(Duration.zero));
      current.dispose();
      expect(tester.takeException(), isNull);
    },
  );
  testWidgets(
    'muted loop, route coverage, lifecycle, clip replacement and disposal',
    (tester) async {
      final previous = VideoPlayerPlatform.instance, fake = TestVideos();
      VideoPlayerPlatform.instance = fake;
      addTearDown(() => VideoPlayerPlatform.instance = previous);
      final current = ValueNotifier(clip(1)), active = ValueNotifier(true);
      await tester.pumpWidget(
        MaterialApp(
          home: ValueListenableBuilder(
            valueListenable: current,
            builder: (_, scene, _) => ValueListenableBuilder(
              valueListenable: active,
              builder: (_, enabled, _) =>
                  ScenePlayer(clip: scene, active: enabled),
            ),
          ),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      expect(fake.playing, {0});
      expect(fake.volumes[0], 0);
      active.value = false;
      await tester.pump();
      await tester.pump();
      expect(fake.playing, isEmpty);
      current.value = clip(2);
      await tester.pumpAndSettle();
      await tester.runAsync(() => Future<void>.delayed(Duration.zero));
      await tester.pumpAndSettle();
      expect(
        fake.disposed,
        contains(0),
        reason:
            'created=${fake.count}; clip=${tester.widget<ScenePlayer>(find.byType(ScenePlayer)).clip!.key}',
      );
      expect(fake.playing, isEmpty);
      active.value = true;
      await tester.pump();
      await tester.pump();
      expect(fake.playing, {1});
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      await tester.pump();
      expect(fake.playing, isEmpty);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pump();
      expect(fake.playing, {1});
      await tester.tap(find.byTooltip('开启声音'));
      await tester.pump();
      expect(fake.volumes[1], 1);
      current.value = clip(3);
      await tester.pump();
      await tester.runAsync(() => Future<void>.delayed(Duration.zero));
      await tester.pump(const Duration(milliseconds: 200));
      expect(fake.disposed, contains(1));
      expect(fake.volumes[2], 1);
      await tester.pumpWidget(const SizedBox());
      await tester.runAsync(() => Future<void>.delayed(Duration.zero));
      await tester.pumpAndSettle();
      expect(fake.disposed, {0, 1, 2});
      current.dispose();
      active.dispose();
      expect(tester.takeException(), isNull);
    },
  );
}
