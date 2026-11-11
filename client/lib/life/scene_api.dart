import 'dart:convert';
import 'package:http/http.dart' as http;

class SceneClip {
  final String id, title, caption;
  final int version;
  final Uri video, poster;
  final List<Map<String, dynamic>> moments;
  SceneClip(Map<String, dynamic> json, Uri base)
    : id = json['id'] as String,
      version = json['version'] as int,
      title = json['title'] as String,
      caption = json['caption'] as String,
      video = mediaUri(base, json['video_url'] as String),
      poster = mediaUri(base, json['poster_url'] as String),
      moments = (json['moments'] as List)
          .map((m) => Map<String, dynamic>.from(m as Map))
          .toList();
  String get key => '$id:$version';
}

Uri mediaUri(Uri base, String path) {
  if (!RegExp(r'^/life-scenes/[a-f0-9-]{36}/(video|poster)\?').hasMatch(path) ||
      path.contains('\\')) {
    throw const FormatException('Invalid media path');
  }
  final result = base.resolve(path);
  if (result.origin != base.origin) {
    throw const FormatException('External media path');
  }
  return result;
}

class SceneSchedule {
  final SceneClip? clip;
  final String slotName;
  final Duration refreshAfter;
  SceneSchedule(Map<String, dynamic> json, Uri base)
    : clip = json['scene'] == null
          ? null
          : SceneClip(Map<String, dynamic>.from(json['scene'] as Map), base),
      slotName = json['slot_name'] as String,
      refreshAfter = Duration(
        milliseconds: DateTime.parse(json['next_refresh_at'] as String)
            .difference(DateTime.parse(json['server_time'] as String))
            .inMilliseconds
            .clamp(1000, 60000)
            .toInt(),
      );
}

class KitchenApi {
  final Uri base;
  final http.Client client;
  KitchenApi(String url, {http.Client? client, bool allowLocalHttp = false})
    : base = Uri.parse(url),
      client = client ?? http.Client() {
    if (base.userInfo.isNotEmpty ||
        base.hasQuery ||
        base.hasFragment ||
        base.host.isEmpty) {
      throw ArgumentError('Plain API origin required');
    }
    if (base.scheme != 'https' &&
        !(allowLocalHttp &&
            base.scheme == 'http' &&
            [
              'localhost',
              '127.0.0.1',
              '10.0.2.2',
              'terminal.local',
            ].contains(base.host))) {
      throw ArgumentError('HTTPS API required');
    }
  }
  Future<Map<String, dynamic>> get(String path, {String? token}) async {
    if (!path.startsWith('/') || path.startsWith('//') || path.contains('\\')) {
      throw ArgumentError('Internal path required');
    }
    final response = await client
        .get(
          base.resolve(path),
          headers: {if (token != null) 'Authorization': 'Bearer $token'},
        )
        .timeout(const Duration(seconds: 12));
    final data =
        jsonDecode(utf8.decode(response.bodyBytes)) as Map<String, dynamic>;
    if (response.statusCode != 200) {
      throw StateError(
        (data['error'] as Map?)?['title'] as String? ?? '暂时未能加载，请稍后重试',
      );
    }
    return data;
  }

  Future<SceneSchedule> current(
    String timezone, {
    String? ipId,
    String? token,
  }) async {
    if (ipId != null && token == null) throw StateError('登录后查看自己的角色');
    final query = Uri(queryParameters: {'tz': timezone, 'ip_id': ?ipId}).query;
    return SceneSchedule(
      await get(
        '${ipId == null ? '/life-scenes/current' : '/me/life-scenes/current'}?$query',
        token: token,
      ),
      base,
    );
  }

  Future<List<Map<String, dynamic>>> catalog() async =>
      ((await get('/catalog/products'))['items'] as List)
          .map((e) => Map<String, dynamic>.from(e as Map))
          .toList();
}
