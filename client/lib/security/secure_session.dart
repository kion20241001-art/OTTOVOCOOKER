import 'dart:convert';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class SecureSession {
  final FlutterSecureStorage storage;
  SecureSession(this.storage);
  Future<void> save(String access, String refresh) async {
    // One encrypted record avoids saving a new access token with an old refresh token.
    await storage.write(
      key: 'ottovo.session.v1',
      value: jsonEncode({'access': access, 'refresh': refresh}),
    );
  }

  Future<String?> _get(String field) async {
    final raw = await storage.read(key: 'ottovo.session.v1');
    return raw == null
        ? null
        : (jsonDecode(raw) as Map<String, dynamic>)[field] as String?;
  }

  Future<String?> access() => _get('access');
  Future<String?> refresh() => _get('refresh');
  Future<void> clear() async {
    await storage.delete(key: 'ottovo.session.v1');
  }
  // No token logging, SharedPreferences, plaintext SQLite or client-side NFC keys.
}
