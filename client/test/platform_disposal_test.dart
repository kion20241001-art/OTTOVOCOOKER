import 'package:flutter_test/flutter_test.dart';
import 'package:video_player/video_player.dart';
import 'package:video_player_platform_interface/video_player_platform_interface.dart';
import 'scene_player_test.dart' show TestVideos;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  test('platform disposal completes', () async {
    final previous = VideoPlayerPlatform.instance, fake = TestVideos();
    VideoPlayerPlatform.instance = fake;
    try {
      final v = VideoPlayerController.networkUrl(
        Uri.parse('https://example.test/a.mp4'),
      );
      await v.initialize();
      await v.dispose().timeout(const Duration(seconds: 2));
      expect(fake.disposed, {0});
    } finally {
      VideoPlayerPlatform.instance = previous;
    }
  });
}
