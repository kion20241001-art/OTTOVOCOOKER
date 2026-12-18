import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ottovocooker_client/main.dart';
import 'package:ottovocooker_client/life/scene_api.dart';
import 'package:ottovocooker_client/life/scene_player.dart';

KitchenApi api({bool catalog = false, bool fail = false}) => KitchenApi(
  'https://api.ottovo.test',
  client: MockClient((request) async {
    if (fail) {
      return http.Response(
        jsonEncode({
          'error': {'title': '暂时无法加载'},
        }),
        503,
        headers: {'content-type': 'application/json'},
      );
    }
    return http.Response(
      jsonEncode(
        request.url.path == '/catalog/products'
            ? {
                'items': catalog
                    ? [
                        {
                          'id': 'sku',
                          'name': '汤锅',
                          'color': '奶白',
                          'ar_ready': false,
                        },
                      ]
                    : [],
              }
            : {
                'scene': null,
                'slot_name': '晚饭时间',
                'server_time': '2026-11-07T10:00:00Z',
                'next_refresh_at': '2026-11-07T10:01:00Z',
              },
      ),
      200,
      headers: {'content-type': 'application/json'},
    );
  }),
);

Future<void> home(
  WidgetTester tester, {
  bool catalog = false,
  bool fail = false,
  Size size = const Size(390, 844),
}) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
  await tester.pumpWidget(
    OttovoApp(
      api: api(catalog: catalog, fail: fail),
      zoneLoader: () => Future.value('Asia/Shanghai'),
    ),
  );
  await tester.pumpAndSettle();
  addTearDown(() => tester.pumpWidget(const SizedBox()));
}

void main() {
  test('catalog decodes Chinese product names', () async {
    expect((await api(catalog: true).catalog()).single['name'], '汤锅');
  });
  test('clock interval uses server time and media URI is same-origin', () {
    final base = Uri.parse('https://api.ottovo.test');
    final data = {
      'scene': null,
      'slot_name': '深夜休息',
      'server_time': '2026-11-07T23:59:30Z',
      'next_refresh_at': '2026-11-08T00:00:00Z',
    };
    expect(SceneSchedule(data, base).refreshAfter, const Duration(seconds: 30));
    for (final path in [
      'https://evil.test/video.mp4',
      '//evil.test/video',
      'javascript:alert(1)',
    ]) {
      expect(() => mediaUri(base, path), throwsFormatException);
    }
    expect(() => KitchenApi('http://evil.test'), throwsArgumentError);
    expect(() => KitchenApi('http://127.0.0.1:8000'), throwsArgumentError);
    expect(
      KitchenApi('http://127.0.0.1:8000', allowLocalHttp: true).base.host,
      '127.0.0.1',
    );
  });
  testWidgets('scene detail keeps refreshing across life slots', (
    tester,
  ) async {
    var slot = '晚饭时间';
    final live = KitchenApi(
      'https://api.ottovo.test',
      client: MockClient(
        (request) async => http.Response(
          jsonEncode(
            request.url.path == '/catalog/products'
                ? {'items': []}
                : {
                    'scene': null,
                    'slot_name': slot,
                    'server_time': '2026-11-07T10:00:00Z',
                    'next_refresh_at': '2026-11-07T10:00:01Z',
                  },
          ),
          200,
          headers: {'content-type': 'application/json'},
        ),
      ),
    );
    await tester.pumpWidget(
      OttovoApp(api: live, zoneLoader: () => Future.value('Asia/Shanghai')),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byType(ScenePlayer));
    await tester.pumpAndSettle();
    expect(find.text('晚饭时间'), findsOneWidget);
    slot = '睡前陪伴';
    await tester.pump(const Duration(seconds: 2));
    await tester.pump();
    expect(find.text('睡前陪伴'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    expect(tester.takeException(), isNull);
  });
  testWidgets('approved home has real controls and no forced login', (
    tester,
  ) async {
    await home(tester);
    expect(find.text('今天，也好好吃饭'), findsOneWidget);
    expect(find.text('开始试摆'), findsOneWidget);
    expect(find.text('NFC激活'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
  testWidgets('NFC action and Android back preserve source tab', (
    tester,
  ) async {
    await home(tester);
    await tester.tap(find.text('NFC激活'));
    await tester.pumpAndSettle();
    expect(find.text('登录后继续'), findsOneWidget);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('今天，也好好吃饭'), findsOneWidget);
    await tester.tap(find.text('食材柜').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('去登录'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('返回刚才的页面'));
    await tester.pumpAndSettle();
    expect(find.text('登录后，记下食材，也记下一餐的日常。'), findsOneWidget);
  });
  testWidgets('trial chooser can return without asset or camera', (
    tester,
  ) async {
    await home(tester);
    await tester.tap(find.text('开始试摆'));
    await tester.pumpAndSettle();
    expect(find.text('选择试摆锅具'), findsOneWidget);
    expect(find.text('锅具正在准备中，稍后再来看看。'), findsOneWidget);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('今天，也好好吃饭'), findsOneWidget);
  });
  testWidgets('guide, scene detail, shop and modal close correctly', (
    tester,
  ) async {
    await home(tester, catalog: true);
    await tester.tap(find.text('认识小厨房'));
    await tester.pumpAndSettle();
    expect(find.text('先逛逛，也可以直接试摆'), findsOneWidget);
    await tester.tap(find.byType(BackButton));
    await tester.pumpAndSettle();
    await tester.tap(find.byType(ScenePlayer));
    await tester.pumpAndSettle();
    expect(find.text('晚饭时间'), findsOneWidget);
    await tester.tap(find.byTooltip('返回我的厨房'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('去小卖部'));
    await tester.pumpAndSettle();
    expect(
      find.text('汤锅'),
      findsOneWidget,
      reason: tester
          .widgetList<Text>(find.byType(Text))
          .map((t) => t.data)
          .join('|'),
    );
    await tester.tap(find.text('试摆'));
    await tester.pumpAndSettle();
    expect(find.text('这款暂不能试摆'), findsOneWidget);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('汤锅'), findsOneWidget);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('今天，也好好吃饭'), findsOneWidget);
  });
  testWidgets('offline fallback remains navigable', (tester) async {
    await home(tester, fail: true);
    expect(find.text('今天，也好好吃饭'), findsOneWidget);
    await tester.tap(find.text('去小卖部'));
    await tester.pumpAndSettle();
    expect(find.text('暂时未能加载，点此重试'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
  testWidgets('compact screen has no overflow', (tester) async {
    await home(tester, size: const Size(320, 640));
    expect(tester.takeException(), isNull);
    expect(find.text('开始试摆'), findsOneWidget);
  });
}
