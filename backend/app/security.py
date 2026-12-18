import base64
import hashlib
import hmac
import json
import os
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False, default=str)

def payload_hash(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()

class Secrets:
    def __init__(self, settings):
        self.pepper = settings.token_pepper.encode()
        self.cipher = AESGCM(base64.urlsafe_b64decode(settings.phone_key))

    def digest(self, purpose, text):
        return hmac.new(self.pepper, (purpose + ':' + text).encode(), hashlib.sha256).hexdigest()

    def encrypt(self, purpose, text):
        nonce = os.urandom(12)
        return nonce + self.cipher.encrypt(nonce, text.encode(), purpose.encode())

    def decrypt(self, purpose, data):
        return self.cipher.decrypt(bytes(data[:12]), bytes(data[12:]), purpose.encode()).decode()
