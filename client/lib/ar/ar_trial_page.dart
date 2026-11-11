import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'ar_contract.dart';
import 'legacy_native_port.dart';
import 'placement_controller.dart';

const arSamplesEnabled =
    kDebugMode || bool.fromEnvironment('ENABLE_AR_SAMPLES');

// Extends the existing kitchen palette. Camera owns the scene; controls stay native,
// legible and scrollable. These bundled assets are approximate static review samples.
class ArTrialPage extends StatefulWidget {
  final Future<bool> Function()? prepare;
  final ArPort Function(int)? portFactory;
  final Widget Function(ValueChanged<int>)? viewBuilder;
  const ArTrialPage({
    super.key,
    this.prepare,
    this.portFactory,
    this.viewBuilder,
  });
  @override
  State<ArTrialPage> createState() => _ArTrialPageState();
}

class _ArTrialPageState extends State<ArTrialPage> with WidgetsBindingObserver {
  PlacementController? _controller;
  StreamSubscription<SurfaceHit>? _hits;
  StreamSubscription<List<List<double>>>? _transforms;
  Future<void> _closing = Future.value();
  SurfaceHit? _hit;
  String _message = '将用相机识别水平面。画面只在手机本地处理。';
  String _sample = 'pot';
  double _height = 0, _placedHeight = 0, _yaw = 0;
  bool _camera = false, _busy = false, _confirmed = false, _leaving = false;
  int _generation = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  Future<void> _stop() async {
    ++_generation;
    final controller = _controller;
    _controller = null;
    final hits = _hits, transforms = _transforms;
    _hits = null;
    _transforms = null;
    _hit = null;
    _camera = false;
    _confirmed = false;
    final previousClose = _closing;
    _closing = () async {
      await previousClose;
      await hits?.cancel();
      await transforms?.cancel();
      await controller?.close();
    }();
    await _closing;
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.detached) {
      unawaited(
        _stop().whenComplete(() {
          if (mounted && !_leaving) {
            setState(() {
              _busy = false;
              _message = '相机已关闭，回到页面后请重新扫描。';
            });
          }
        }),
      );
    }
  }

  Future<void> _start() async {
    if (_busy || _leaving) return;
    setState(() => _busy = true);
    final generation = ++_generation;
    try {
      await _closing;
      final prepare =
          widget.prepare ??
          () async {
            if (kIsWeb ||
                ![
                  TargetPlatform.android,
                  TargetPlatform.iOS,
                ].contains(defaultTargetPlatform)) {
              return false;
            }
            final port = LegacyNativeArPort();
            return await port.isSupported() && await port.prepareSession();
          };
      final ready = await prepare();
      if (!mounted || generation != _generation) return;
      setState(() {
        _camera = ready;
        _message = ready
            ? '缓慢移动手机扫描台面，再点选锅底接触的位置。'
            : 'AR服务或相机权限不可用，请检查权限与设备支持后重试。';
      });
    } catch (_) {
      if (mounted && generation == _generation) {
        setState(() => _message = 'AR未能启动，请确认AR服务安装和相机权限后重试。');
      }
    } finally {
      if (mounted && generation == _generation) setState(() => _busy = false);
    }
  }

  Future<void> _created(int id, int generation) async {
    if (!mounted || generation != _generation || _controller != null) return;
    final controller = PlacementController(
      widget.portFactory?.call(id) ?? LegacyNativeArPort(viewId: id),
    );
    _controller = controller;
    void failure(Object _) {
      if (!mounted || generation != _generation) return;
      unawaited(
        _stop().whenComplete(() {
          if (mounted) setState(() => _message = '跟踪或相机出现异常，请重新扫描。');
        }),
      );
    }

    _hits = controller.port.hits.listen((hit) {
      if (!mounted || generation != _generation) return;
      setState(() {
        _hit = hit.tracking ? hit : null;
        _confirmed = false;
        _message = hit.tracking ? '位置已选中，请核对接触高度并确认。' : '跟踪已丢失，请缓慢移动手机，重新点选台面。';
      });
    }, onError: failure);
    _transforms = controller.port.productTransformChains.listen((_) {
      if (mounted &&
          generation == _generation &&
          controller.phase == PlacementPhase.closed) {
        failure(StateError('Invalid pose'));
      }
    }, onError: failure);
    try {
      await controller.start();
      if (!mounted || generation != _generation) await controller.close();
    } catch (error) {
      failure(error);
    }
  }

  Future<void> _place() async {
    final controller = _controller, hit = _hit;
    if (_busy || !_confirmed || controller == null || hit == null) return;
    final generation = _generation;
    setState(() => _busy = true);
    try {
      controller.confirmContact(
        ContactSelection(
          hit,
          source: ContactSource.manualHeightReference,
          heightOffsetMetres: _height / 1000,
        ),
        userConfirmed: _confirmed,
      );
      await controller.switchSku(_sample, {'sample_id': _sample}, const {});
      if (mounted && generation == _generation) {
        setState(() {
          _yaw = 0;
          _placedHeight = _height / 1000;
          _message = '已放置。手动高度参考，未验证贴合精度。';
        });
      }
    } catch (_) {
      if (mounted && generation == _generation) {
        setState(() => _message = '放置未完成，请重新点选台面并确认；原有模型将尽可能保留。');
      }
    } finally {
      if (mounted && generation == _generation) setState(() => _busy = false);
    }
  }

  Future<void> _rotate(double value) async {
    if (_busy || _controller?.phase != PlacementPhase.placed) return;
    final generation = _generation;
    setState(() {
      _busy = true;
      _yaw = value;
    });
    try {
      await _controller!.port.setProductPose([0, _placedHeight, 0], value);
    } catch (_) {
      if (mounted && generation == _generation) {
        setState(() => _message = '旋转未完成，请重新确认跟踪状态。');
      }
    } finally {
      if (mounted && generation == _generation) setState(() => _busy = false);
    }
  }

  Future<void> _leave() async {
    if (_leaving) return;
    _leaving = true;
    await _stop();
    if (mounted) Navigator.of(context).pop();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    unawaited(_stop());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final generation = _generation;
    return PopScope(
      canPop: !_camera && !_busy,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) unawaited(_leave());
      },
      child: Scaffold(
        appBar: AppBar(
          title: const Text('厨房 AR 试摆'),
          leading: BackButton(onPressed: _leave),
        ),
        body: Column(
          children: [
            Expanded(
              child: _camera
                  ? (widget.viewBuilder?.call(
                          (id) => _created(id, generation),
                        ) ??
                        switch (defaultTargetPlatform) {
                          TargetPlatform.android => AndroidView(
                            viewType: 'ottovo/ar_view',
                            onPlatformViewCreated: (id) =>
                                _created(id, generation),
                          ),
                          TargetPlatform.iOS => UiKitView(
                            viewType: 'ottovo/ar_view',
                            onPlatformViewCreated: (id) =>
                                _created(id, generation),
                          ),
                          _ => const Center(child: Text('请使用支持AR的手机')),
                        })
                  : SingleChildScrollView(
                      child: Padding(
                        padding: const EdgeInsets.all(24),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(Icons.view_in_ar_outlined, size: 64),
                            const SizedBox(height: 20),
                            const Text(
                              '把锅具放进自己的厨房',
                              style: TextStyle(
                                fontSize: 22,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            const SizedBox(height: 12),
                            const Text(
                              '静态联调样例：锅体外径28cm、高15cm、底径19.5cm。把手和锅盖为近似造型，IP暂无动作。',
                            ),
                            const SizedBox(height: 20),
                            FilledButton(
                              onPressed: _busy ? null : _start,
                              child: Text(_busy ? '正在检查…' : '开启相机并扫描'),
                            ),
                          ],
                        ),
                      ),
                    ),
            ),
            SafeArea(
              top: false,
              child: ConstrainedBox(
                constraints: BoxConstraints(
                  maxHeight: MediaQuery.sizeOf(context).height * .48,
                ),
                child: SingleChildScrollView(
                  padding: const EdgeInsets.fromLTRB(20, 12, 20, 16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Semantics(liveRegion: true, child: Text(_message)),
                      if (_camera) ...[
                        const SizedBox(height: 12),
                        SegmentedButton<String>(
                          segments: const [
                            ButtonSegment(value: 'pot', label: Text('28cm锅具')),
                            ButtonSegment(value: 'zhazha', label: Text('喳喳IP')),
                          ],
                          selected: {_sample},
                          onSelectionChanged: _busy
                              ? null
                              : (v) => setState(() => _sample = v.first),
                        ),
                        Text('接触高度补偿：${_height.round()} mm'),
                        Slider(
                          semanticFormatterCallback: (v) => '${v.round()}毫米',
                          value: _height,
                          min: 0,
                          max: 200,
                          divisions: 40,
                          onChanged: _busy
                              ? null
                              : (v) => setState(() {
                                  _height = v;
                                  _confirmed = false;
                                }),
                        ),
                        CheckboxListTile(
                          contentPadding: EdgeInsets.zero,
                          title: const Text('我已核对锅底接触位置与高度'),
                          value: _confirmed,
                          onChanged: _busy || _hit == null
                              ? null
                              : (v) => setState(() => _confirmed = v!),
                        ),
                        FilledButton(
                          onPressed: _busy || !_confirmed || _hit == null
                              ? null
                              : _place,
                          child: Text(_busy ? '处理中…' : '确认并放置'),
                        ),
                        TextButton.icon(
                          onPressed: _busy
                              ? null
                              : () async {
                                  await _stop();
                                  if (!mounted) return;
                                  setState(() {});
                                  await _start();
                                },
                          icon: const Icon(Icons.refresh),
                          label: const Text('重新扫描'),
                        ),
                        if (_controller?.phase == PlacementPhase.placed) ...[
                          const Text('旋转方向（保持真实尺寸，不支持捏合缩放）'),
                          Slider(
                            semanticFormatterCallback: (v) =>
                                "${(v * 180 / 3.14159).round()}度",
                            label: "旋转${(_yaw * 180 / 3.14159).round()}度",
                            value: _yaw,
                            min: -3.14159,
                            max: 3.14159,
                            onChanged: _busy
                                ? null
                                : (v) => setState(() => _yaw = v),
                            onChangeEnd: _rotate,
                          ),
                        ],
                      ],
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
