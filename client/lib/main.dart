import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_timezone/flutter_timezone.dart';
import 'life/scene_api.dart';
import 'life/scene_player.dart';

import 'theme.dart';
import 'ar/ar_trial_page.dart';

Future<String> deviceZone() async {
  try {
    return (await FlutterTimezone.getLocalTimezone()).identifier;
  } catch (_) {
    return 'Asia/Shanghai';
  }
}

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  if (kIsWeb) WidgetsBinding.instance.ensureSemantics();
  runApp(
    OttovoApp(
      api: KitchenApi(
        const String.fromEnvironment(
          'API_BASE_URL',
          defaultValue: 'https://api.ottovo.example',
        ),
        allowLocalHttp:
            kDebugMode && const bool.fromEnvironment('DEV_ALLOW_LOCAL_HTTP'),
      ),
    ),
  );
}

class OttovoApp extends StatelessWidget {
  final KitchenApi api;
  final Future<String> Function() zoneLoader;
  const OttovoApp({super.key, required this.api, this.zoneLoader = deviceZone});
  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'OTTOVO 小厨房',
    debugShowCheckedModeBanner: false,
    builder: (context, child) => Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 480),
        child: child,
      ),
    ),
    theme: ThemeData(
      useMaterial3: true,
      colorScheme: ColorScheme.fromSeed(
        seedColor: ink,
        primary: brick,
        surface: paper,
      ),
      scaffoldBackgroundColor: paper,
      textTheme: const TextTheme(
        bodyMedium: TextStyle(color: ink, fontSize: 15),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: brick,
          foregroundColor: Colors.white,
          minimumSize: const Size(48, 50),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
          ),
        ),
      ),
    ),
    home: KitchenShell(api: api, zoneLoader: zoneLoader),
  );
}

class KitchenShell extends StatefulWidget {
  final KitchenApi api;
  final Future<String> Function() zoneLoader;
  const KitchenShell({super.key, required this.api, required this.zoneLoader});
  @override
  State<KitchenShell> createState() => _KitchenShellState();
}

class _KitchenShellState extends State<KitchenShell>
    with WidgetsBindingObserver {
  int _tab = 0, _request = 0;
  bool _covered = false, _foreground = true, _liveScene = false;
  String _zone = 'Asia/Shanghai';
  final _schedule = ValueNotifier<SceneSchedule?>(null);
  Timer? _timer;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _start();
  }

  Future<void> _start() async {
    final zone = await widget.zoneLoader();
    if (!mounted) return;
    _zone = zone;
    unawaited(_refresh());
  }

  Future<void> _refresh() async {
    _timer?.cancel();
    if (!mounted || _tab != 0 || (_covered && !_liveScene) || !_foreground) {
      return;
    }
    final request = ++_request;
    Duration next = const Duration(seconds: 30);
    try {
      final schedule = await widget.api.current(_zone);
      if (!mounted || request != _request) return;
      setState(() => _schedule.value = schedule);
      next = schedule.refreshAfter;
    } catch (_) {
      if (mounted && request == _request) {
        setState(() => _schedule.value = null);
      }
    }
    if (mounted &&
        request == _request &&
        _tab == 0 &&
        (!_covered || _liveScene) &&
        _foreground) {
      _timer = Timer(next, _refresh);
    }
  }

  Future<void> _open(
    Widget page, {
    String? route,
    bool liveScene = false,
  }) async {
    _timer?.cancel();
    _request++;
    setState(() {
      _covered = true;
      _liveScene = liveScene;
    });
    if (liveScene) unawaited(_refresh());
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        settings: RouteSettings(name: route),
        builder: (_) => page,
      ),
    );
    if (!mounted) return;
    setState(() {
      _covered = false;
      _liveScene = false;
    });
    unawaited(_refresh());
  }

  void _select(int index) {
    if (index == 2) {
      unawaited(
        _open(const LoginGate(reason: '登录后，就能用 NFC 卡片激活你的厨房搭子。'), route: 'P01'),
      );
      return;
    }
    _timer?.cancel();
    _request++;
    setState(() => _tab = index);
    if (index == 0) unawaited(_refresh());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _foreground = state == AppLifecycleState.resumed;
    _timer?.cancel();
    if (_foreground) unawaited(_start());
  }

  @override
  void dispose() {
    _request++;
    _timer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    _schedule.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final clip = _schedule.value?.clip;
    final bodies = <Widget>[
      KitchenHome(
        clip: clip,
        active: _tab == 0 && !_covered && _foreground,
        onScene: () => _open(
          ValueListenableBuilder<SceneSchedule?>(
            valueListenable: _schedule,
            builder: (_, schedule, _) => LifeSceneView(
              clip: schedule?.clip,
              slotName: schedule?.slotName ?? '厨房日常',
            ),
          ),
          liveScene: true,
        ),
        onTry: () =>
            _open(CatalogPage(api: widget.api, trial: true), route: 'P24'),
        onShop: () => _select(3),
        onLearn: () => _open(const KitchenGuide()),
      ),
      GuestPage(
        title: '食材柜',
        icon: Icons.kitchen_outlined,
        message: '登录后，记下食材，也记下一餐的日常。',
        onLogin: () =>
            _open(const LoginGate(reason: '登录后记录自己的食材。'), route: 'P01'),
      ),
      CatalogPage(api: widget.api, embedded: true),
      GuestPage(
        title: '我的',
        icon: Icons.person_outline,
        message: '把厨房里的小日常，慢慢留在这里。',
        onLogin: () =>
            _open(const LoginGate(reason: '登录后查看自己的角色与记录。'), route: 'P01'),
      ),
    ];
    return PopScope(
      canPop: _tab == 0,
      onPopInvokedWithResult: (popped, result) {
        if (!popped) _select(0);
      },
      child: Scaffold(
        body: SafeArea(
          bottom: false,
          child: IndexedStack(
            index: _tab < 2 ? _tab : _tab - 1,
            children: bodies,
          ),
        ),
        bottomNavigationBar: SafeArea(
          top: false,
          child: SizedBox(
            height: 76,
            child: Row(
              children: List.generate(5, (i) {
                const labels = ['我的厨房', '食材柜', 'NFC激活', '小卖部', '我的'];
                const icons = [
                  Icons.home_outlined,
                  Icons.kitchen_outlined,
                  Icons.nfc,
                  Icons.storefront_outlined,
                  Icons.person_outline,
                ];
                return Expanded(
                  child: Semantics(
                    selected: i != 2 && _tab == i,
                    button: true,
                    child: InkWell(
                      onTap: () => _select(i),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          if (i == 2)
                            Container(
                              width: 48,
                              height: 48,
                              decoration: const BoxDecoration(
                                color: brick,
                                shape: BoxShape.circle,
                              ),
                              child: const Icon(
                                Icons.nfc,
                                color: Colors.white,
                                size: 30,
                              ),
                            )
                          else
                            Icon(
                              icons[i],
                              color: _tab == i ? brick : ink,
                              size: 27,
                            ),
                          const SizedBox(height: 3),
                          Text(
                            labels[i],
                            style: TextStyle(
                              fontSize: 12,
                              color: _tab == i ? brick : ink,
                              fontWeight: _tab == i
                                  ? FontWeight.w700
                                  : FontWeight.w500,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                );
              }),
            ),
          ),
        ),
      ),
    );
  }
}

class KitchenHome extends StatelessWidget {
  final SceneClip? clip;
  final bool active;
  final VoidCallback onScene, onTry, onShop, onLearn;
  const KitchenHome({
    super.key,
    this.clip,
    required this.active,
    required this.onScene,
    required this.onTry,
    required this.onShop,
    required this.onLearn,
  });
  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, size) {
      final small = size.maxHeight < 650;
      final content = Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: EdgeInsets.fromLTRB(22, small ? 12 : 22, 22, 0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Text(
                      'OTTOVO',
                      style: TextStyle(
                        fontSize: 27,
                        fontWeight: FontWeight.w900,
                        letterSpacing: -1,
                        color: ink,
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 4,
                      ),
                      decoration: BoxDecoration(
                        color: const Color(0xffffcdaa),
                        borderRadius: BorderRadius.circular(30),
                      ),
                      child: const Text(
                        '公共演示',
                        style: TextStyle(
                          fontWeight: FontWeight.w600,
                          color: ink,
                          fontSize: 12,
                        ),
                      ),
                    ),
                  ],
                ),
                SizedBox(height: small ? 18 : 28),
                const Text(
                  '今天，也好好吃饭',
                  style: TextStyle(
                    fontSize: 29,
                    fontWeight: FontWeight.w800,
                    color: ink,
                    letterSpacing: -.8,
                  ),
                ),
                const SizedBox(height: 8),
                const Text(
                  '在 OTTOVO 的小厨房，轻松摆好锅具，\n让下厨与生活更有温度。',
                  style: TextStyle(
                    fontSize: 14,
                    color: Color(0xff5b7067),
                    height: 1.6,
                  ),
                ),
              ],
            ),
          ),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.only(top: 8),
              child: ClipRect(
                child: ScenePlayer(
                  clip: clip,
                  active: active,
                  blendEdges: true,
                  onOpen: onScene,
                ),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 18),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                FilledButton(
                  onPressed: onTry,
                  child: const Text(
                    '开始试摆',
                    style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700),
                  ),
                ),
                const SizedBox(height: 14),
                Row(
                  children: [
                    Expanded(
                      child: _support(
                        Icons.soup_kitchen_outlined,
                        '认识小厨房',
                        onLearn,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: _support(
                        Icons.storefront_outlined,
                        '去小卖部',
                        onShop,
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      );
      return SingleChildScrollView(
        child: SizedBox(
          height: math.max(
            size.maxHeight,
            560 * MediaQuery.textScalerOf(context).scale(1),
          ),
          child: content,
        ),
      );
    },
  );
  Widget _support(IconData icon, String text, VoidCallback tap) => Material(
    color: Colors.white,
    borderRadius: BorderRadius.circular(16),
    child: InkWell(
      borderRadius: BorderRadius.circular(16),
      onTap: tap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 16),
        child: Row(
          children: [
            Icon(icon, color: ink, size: 25),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                text,
                style: const TextStyle(
                  color: ink,
                  fontWeight: FontWeight.w600,
                  fontSize: 14,
                ),
              ),
            ),
            const Icon(Icons.chevron_right, color: ink, size: 18),
          ],
        ),
      ),
    ),
  );
}

class LifeSceneView extends StatelessWidget {
  final SceneClip? clip;
  final String slotName;
  const LifeSceneView({super.key, this.clip, required this.slotName});
  @override
  Widget build(BuildContext context) => Scaffold(
    body: Stack(
      children: [
        Positioned.fill(child: ScenePlayer(clip: clip)),
        Positioned(
          left: 0,
          right: 0,
          top: 0,
          height: 380,
          child: IgnorePointer(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [
                    Colors.black.withValues(alpha: .65),
                    Colors.transparent,
                  ],
                ),
              ),
            ),
          ),
        ),
        SafeArea(
          child: SingleChildScrollView(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(24, 8, 24, 0),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  IconButton.filledTonal(
                    tooltip: '返回我的厨房',
                    onPressed: () => Navigator.pop(context),
                    icon: const Icon(Icons.arrow_back_ios_new),
                  ),
                  const SizedBox(height: 42),
                  Text(
                    slotName,
                    style: const TextStyle(color: Colors.white, fontSize: 14),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    clip?.title ?? '今天，也好好吃饭',
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 28,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  if (clip?.caption.isNotEmpty ?? false)
                    Padding(
                      padding: const EdgeInsets.only(top: 14),
                      child: Text(
                        clip!.caption,
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 15,
                        ),
                      ),
                    ),
                  if (clip == null)
                    const Padding(
                      padding: EdgeInsets.only(top: 16),
                      child: Text(
                        '先看看小厨房，新的生活画面准备好后会出现在这里。',
                        style: TextStyle(color: Colors.white, height: 1.6),
                      ),
                    ),
                  for (final moment
                      in clip?.moments ?? <Map<String, dynamic>>[])
                    Padding(
                      padding: const EdgeInsets.only(top: 22),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '${((moment['minute'] as int) ~/ 60).toString().padLeft(2, '0')}:${((moment['minute'] as int) % 60).toString().padLeft(2, '0')}',
                            style: const TextStyle(
                              color: Colors.white70,
                              fontSize: 13,
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            moment['text'] as String,
                            style: const TextStyle(
                              color: Colors.white,
                              fontSize: 15,
                            ),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ],
    ),
  );
}

class KitchenGuide extends StatelessWidget {
  const KitchenGuide({super.key});
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('认识小厨房')),
    body: ListView(
      padding: const EdgeInsets.all(24),
      children: const [
        Text(
          '先逛逛，也可以直接试摆',
          style: TextStyle(fontSize: 24, fontWeight: FontWeight.w700),
        ),
        SizedBox(height: 20),
        Text('选择锅具，看看放在自己厨房里的样子。试摆不需要先激活角色。', style: TextStyle(height: 1.8)),
        SizedBox(height: 28),
        Text(
          '一张 NFC 卡，一位厨房搭子',
          style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700),
        ),
        SizedBox(height: 12),
        Text(
          '登录后，将 NFC 卡靠近手机感应区，按页面提示确认激活。角色会随生活时段呈现不同日常。',
          style: TextStyle(height: 1.8),
        ),
      ],
    ),
  );
}

class LoginGate extends StatelessWidget {
  final String reason;
  const LoginGate({super.key, required this.reason});
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('登录后继续')),
    body: Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            reason,
            style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 20),
          const Text(
            '正式登录与 NFC 激活服务尚未接通。你可以先返回浏览商品和试摆入口。',
            style: TextStyle(height: 1.8),
          ),
          const SizedBox(height: 28),
          FilledButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('返回刚才的页面'),
          ),
        ],
      ),
    ),
  );
}

class GuestPage extends StatelessWidget {
  final String title, message;
  final IconData icon;
  final VoidCallback onLogin;
  const GuestPage({
    super.key,
    required this.title,
    required this.message,
    required this.icon,
    required this.onLogin,
  });
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(title)),
    body: Center(
      child: Padding(
        padding: const EdgeInsets.all(28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 46, color: ink),
            const SizedBox(height: 24),
            Text(
              message,
              textAlign: TextAlign.center,
              style: const TextStyle(height: 1.8),
            ),
            const SizedBox(height: 24),
            FilledButton(onPressed: onLogin, child: const Text('去登录')),
          ],
        ),
      ),
    ),
  );
}

class CatalogPage extends StatefulWidget {
  final KitchenApi api;
  final bool trial, embedded;
  const CatalogPage({
    super.key,
    required this.api,
    this.trial = false,
    this.embedded = false,
  });
  @override
  State<CatalogPage> createState() => _CatalogPageState();
}

class _CatalogPageState extends State<CatalogPage> {
  late Future<List<Map<String, dynamic>>> _items;
  @override
  void initState() {
    super.initState();
    _items = widget.api.catalog();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      automaticallyImplyLeading: !widget.embedded,
      title: Text(widget.trial ? '选择试摆锅具' : '小卖部'),
      bottom: arSamplesEnabled
          ? PreferredSize(
              preferredSize: const Size.fromHeight(48),
              child: TextButton.icon(
                onPressed: () => Navigator.push(
                  context,
                  MaterialPageRoute<void>(builder: (_) => const ArTrialPage()),
                ),
                icon: const Icon(Icons.view_in_ar_outlined),
                label: const Text('试摆28cm联调样例'),
              ),
            )
          : null,
    ),
    body: FutureBuilder<List<Map<String, dynamic>>>(
      future: _items,
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return const Center(child: CircularProgressIndicator());
        }
        if (snapshot.hasError) {
          return Center(
            child: TextButton(
              onPressed: () => setState(() => _items = widget.api.catalog()),
              child: const Text('暂时未能加载，点此重试'),
            ),
          );
        }
        if (snapshot.data!.isEmpty) {
          return const Center(
            child: Padding(
              padding: EdgeInsets.all(28),
              child: Text('锅具正在准备中，稍后再来看看。'),
            ),
          );
        }
        return ListView.separated(
          padding: const EdgeInsets.all(20),
          itemCount: snapshot.data!.length,
          separatorBuilder: (_, _) => const Divider(),
          itemBuilder: (context, i) {
            final item = snapshot.data![i];
            return ListTile(
              title: Text(item['name'] as String),
              subtitle: Text(item['color'] as String),
              trailing: TextButton(
                onPressed: () => showDialog<void>(
                  context: context,
                  builder: (context) => AlertDialog(
                    title: const Text('这款暂不能试摆'),
                    content: const Text('模型与设备能力通过验证后，会开放试摆。'),
                    actions: [
                      TextButton(
                        onPressed: () => Navigator.pop(context),
                        child: const Text('我知道了'),
                      ),
                    ],
                  ),
                ),
                child: const Text('试摆'),
              ),
            );
          },
        );
      },
    ),
  );
}
