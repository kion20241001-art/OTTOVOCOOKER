import 'dart:convert';
import 'dart:io';
import 'package:crypto/crypto.dart';
import 'package:cryptography/cryptography.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class DraftStore {
  final Directory
  privateDirectory; // Platform application-support directory; exclude from backups.
  final FlutterSecureStorage secrets;
  final AesGcm cipher = AesGcm.with256bits();
  static const schemaVersion = 1;
  static const ttl = Duration(days: 7);
  Future<SecretKey>? _keyFuture;
  DraftStore(this.privateDirectory, this.secrets);
  String scope(String account, String business) => '$account::$business';
  File _file(String account, String business) => File(
    '${privateDirectory.path}/${sha256.convert(utf8.encode(scope(account, business)))}.enc',
  );
  Future<SecretKey> _key() => _keyFuture ??= _loadKey();
  Future<SecretKey> _loadKey() async {
    // Instantiate once through app dependency injection to serialize first key creation.
    var encoded = await secrets.read(key: 'ottovo.draft.key.v1');
    if (encoded == null) {
      final key = await cipher.newSecretKey();
      encoded = base64Encode(await key.extractBytes());
      await secrets.write(key: 'ottovo.draft.key.v1', value: encoded);
    }
    return SecretKey(base64Decode(encoded));
  }

  Future<void> write(
    String account,
    String business,
    Map<String, dynamic> data,
  ) async {
    final now = DateTime.now().toUtc();
    final record = {
      'schema_version': schemaVersion,
      'account': account,
      'business': business,
      'updated_at': now.toIso8601String(),
      'expires_at': now.add(ttl).toIso8601String(),
      'data': data,
    };
    final box = await cipher.encrypt(
      utf8.encode(jsonEncode(record)),
      secretKey: await _key(),
      aad: utf8.encode(scope(account, business)),
    );
    final envelope = jsonEncode({
      'nonce': base64Encode(box.nonce),
      'ciphertext': base64Encode(box.cipherText),
      'mac': base64Encode(box.mac.bytes),
    });
    await privateDirectory.create(recursive: true);
    final file = _file(account, business),
        temporary = File('${_file(account, business).path}.partial');
    await temporary.writeAsString(envelope, flush: true);
    await temporary.rename(file.path);
  }

  Future<Map<String, dynamic>?> read(String account, String business) async {
    final file = _file(account, business);
    if (!await file.exists()) return null;
    final envelope =
        jsonDecode(await file.readAsString()) as Map<String, dynamic>;
    final box = SecretBox(
      base64Decode(envelope['ciphertext']),
      nonce: base64Decode(envelope['nonce']),
      mac: Mac(base64Decode(envelope['mac'])),
    );
    final clear = await cipher.decrypt(
      box,
      secretKey: await _key(),
      aad: utf8.encode(scope(account, business)),
    );
    final record = jsonDecode(utf8.decode(clear)) as Map<String, dynamic>;
    if (record['schema_version'] != schemaVersion ||
        record['account'] != account ||
        record['business'] != business ||
        !DateTime.parse(record['expires_at']).isAfter(DateTime.now().toUtc())) {
      await file.delete();
      return null;
    }
    return Map<String, dynamic>.from(record['data']);
  }

  Future<void> adoptGuestPhoto(
    String account,
    String business, {
    required bool explicitlyConfirmed,
  }) async {
    if (!explicitlyConfirmed || account == 'guest') {
      throw StateError('Explicit account adoption required');
    }
    if (await read(account, business) != null) {
      throw StateError('Resolve existing account draft first');
    }
    final guest = await read('guest', business);
    if (guest == null) throw StateError('Guest draft unavailable');
    await write(account, business, {...guest, 'explicitly_adopted': true});
    await _file('guest', business).delete();
  }
  // Store selected private photo bytes inside encrypted draft data (base64) or an encrypted blob,
  // never a plaintext copy in the public gallery/cache. System export is a separate explicit action.
}
