import 'dart:async';
import 'package:flutter/material.dart';
import 'package:video_player/video_player.dart';
import 'scene_api.dart';
import '../theme.dart';

/// A single controller per surface. Stale initialization cannot replace a newer clip.
class ScenePlayer extends StatefulWidget {
  final SceneClip? clip;
  final bool active;
  final bool blendEdges;
  final VoidCallback? onOpen;
  const ScenePlayer({
    super.key,
    this.clip,
    this.active = true,
    this.blendEdges = false,
    this.onOpen,
  });
  @override
  State<ScenePlayer> createState() => _ScenePlayerState();
}

class _ScenePlayerState extends State<ScenePlayer> with WidgetsBindingObserver {
  VideoPlayerController? _video;
  Uri? _loadedUri;
  int _generation = 0;
  bool _muted = true,
      _failed = false,
      _foreground = true,
      _reduceMotion = false,
      _manualPlay = false;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _load();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _reduceMotion = MediaQuery.disableAnimationsOf(context);
    _sync();
  }

  @override
  void didUpdateWidget(ScenePlayer old) {
    super.didUpdateWidget(old);
    final expires =
        int.tryParse(widget.clip?.video.queryParameters['expires'] ?? '') ?? 0;
    final loaded =
        int.tryParse(_loadedUri?.queryParameters['expires'] ?? '') ?? expires;
    if (old.clip?.key != widget.clip?.key ||
        expires - loaded >= 240 ||
        (_failed && old.clip?.video != widget.clip?.video)) {
      _load();
    } else {
      _sync();
    }
  }

  Future<void> _load() async {
    final generation = ++_generation;
    final old = _video;
    _video = null;
    _failed = false;
    try {
      await old?.dispose();
      if (!mounted || generation != _generation) return;
      final clip = widget.clip;
      _loadedUri = clip?.video;
      if (clip == null) return;
      final video = VideoPlayerController.networkUrl(clip.video);
      _video = video;
      video.addListener(() => _failure(video));
      await video.initialize().timeout(const Duration(seconds: 15));
      if (!mounted || generation != _generation) return;
      await video.setLooping(true);
      await video.setVolume(_muted ? 0 : 1);
      if (!mounted || generation != _generation) return;
      _sync();
      setState(() {});
    } catch (_) {
      if (mounted && generation == _generation) {
        setState(() => _failed = true);
        _sync();
      }
    }
  }

  void _failure(VideoPlayerController source) {
    if (mounted && source == _video && source.value.hasError && !_failed) {
      _failed = true;
      _sync();
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && source == _video) setState(() {});
      });
    }
  }

  void _sync() {
    final video = _video;
    if (video == null || !video.value.isInitialized) return;
    final play =
        widget.active &&
        _foreground &&
        !_failed &&
        (!_reduceMotion || _manualPlay);
    unawaited(
      (play ? video.play() : video.pause()).catchError((_) {
        if (mounted) setState(() => _failed = true);
      }),
    );
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _foreground = state == AppLifecycleState.resumed;
    _sync();
  }

  @override
  void dispose() {
    _generation++;
    WidgetsBinding.instance.removeObserver(this);
    unawaited(_video?.dispose());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final video = _video;
    final ready = video != null && video.value.isInitialized && !_failed;
    return Stack(
      fit: StackFit.expand,
      children: [
        Image.asset(
          'assets/images/kitchen-poster.png',
          fit: BoxFit.cover,
          alignment: const Alignment(0, .25),
        ),
        if (widget.clip != null)
          Image.network(
            widget.clip!.poster.toString(),
            fit: BoxFit.cover,
            errorBuilder: (_, _, _) => const SizedBox.shrink(),
          ),
        if (ready)
          ClipRect(
            child: FittedBox(
              fit: BoxFit.cover,
              child: SizedBox(
                width: video.value.size.width,
                height: video.value.size.height,
                child: VideoPlayer(video),
              ),
            ),
          ),
        if (widget.blendEdges)
          const IgnorePointer(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [
                    paper,
                    Colors.transparent,
                    Colors.transparent,
                    paper,
                  ],
                  stops: [0, .12, .88, 1],
                ),
              ),
            ),
          ),
        if (widget.onOpen != null)
          Semantics(
            button: true,
            label: '查看厨房生活画面',
            child: GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTap: widget.onOpen,
            ),
          ),
        if (ready)
          Positioned(
            right: 10,
            bottom: 10,
            child: IconButton.filledTonal(
              tooltip: _muted ? '开启声音' : '关闭声音',
              onPressed: () {
                setState(() => _muted = !_muted);
                unawaited(video.setVolume(_muted ? 0 : 1));
              },
              icon: Icon(
                _muted ? Icons.volume_off_outlined : Icons.volume_up_outlined,
              ),
            ),
          ),
        if (ready && _reduceMotion && !_manualPlay)
          Center(
            child: FilledButton.icon(
              onPressed: () {
                setState(() => _manualPlay = true);
                _sync();
              },
              icon: const Icon(Icons.play_arrow),
              label: const Text('播放画面'),
            ),
          ),
        if (_failed)
          Positioned(
            left: 10,
            bottom: 10,
            child: FilledButton.tonalIcon(
              onPressed: () => setState(() {
                _load();
              }),
              icon: const Icon(Icons.refresh),
              label: const Text('重新加载画面'),
            ),
          ),
      ],
    );
  }
}
