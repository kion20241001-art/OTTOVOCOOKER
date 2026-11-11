import 'dart:io';
import 'package:crypto/crypto.dart';

class ModelLoader {
  final Set<String> approvedHosts;
  final Directory privateCache;
  static const securityMaxBytes = 50 * 1024 * 1024;
  ModelLoader(this.approvedHosts, this.privateCache);
  Future<File> download(Map<String, dynamic> asset, String platform) async {
    final format = asset['format'];
    if ((platform == 'ios' && format != 'usdz') ||
        (platform == 'android' && format != 'glb')) {
      throw StateError('Platform asset unavailable');
    }
    final digest = asset['sha256'] as String;
    if (!RegExp(r'^[a-f0-9]{64}$').hasMatch(digest)) {
      throw FormatException('Invalid hash');
    }
    final uri = Uri.parse(asset['url'] as String);
    if (uri.scheme != 'https' ||
        !approvedHosts.contains(uri.host) ||
        uri.userInfo.isNotEmpty) {
      throw StateError('Unapproved asset source');
    }
    await privateCache.create(recursive: true);
    final target = File('${privateCache.path}/$digest.$format');
    if (await target.exists() &&
        sha256.convert(await target.readAsBytes()).toString() == digest) {
      return target;
    }
    final temporary = File('${target.path}.partial');
    final client = HttpClient()
      ..connectionTimeout = const Duration(seconds: 10);
    try {
      final req = await client.getUrl(uri);
      req.followRedirects = false;
      final res = await req.close().timeout(const Duration(seconds: 20));
      if (res.statusCode != 200 || res.contentLength > securityMaxBytes) {
        throw StateError('Asset download failed');
      }
      final sink = temporary.openWrite();
      var count = 0;
      try {
        await for (final bytes in res.timeout(const Duration(seconds: 20))) {
          count += bytes.length;
          if (count > securityMaxBytes) throw StateError('Asset too large');
          sink.add(bytes);
        }
      } finally {
        await sink.close();
      }
      if (sha256.convert(await temporary.readAsBytes()).toString() != digest) {
        throw StateError('Asset integrity failed');
      }
      return await temporary.rename(target.path);
    } finally {
      client.close(force: true);
      if (await temporary.exists()) await temporary.delete();
    }
  }
}
