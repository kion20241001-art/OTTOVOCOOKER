import os
from dataclasses import dataclass
from pathlib import Path

IDEMPOTENCY_MIN_HOURS = 24
ACCESS_TTL_SECONDS = 900
REFRESH_TTL_SECONDS = 2592000
VERIFICATION_TTL_SECONDS = 180
MAX_TASK_ATTEMPTS = 3
TASK_LEASE_SECONDS = 90
MAX_UPLOAD_BYTES = 20 * 1024 * 1024
MAX_IMAGE_PIXELS = 24_000_000
MAX_VIDEO_SECONDS = 60
MODEL_TRIANGLE_BUDGET = 100_000  # Performance target, not platform/security hard limit.
MODEL_TEXTURE_BUDGET = 2048
MODEL_PACKAGE_BUDGET = 15 * 1024 * 1024
MODEL_SECURITY_MAX_BYTES = 50 * 1024 * 1024
UNIT_SCALE = (1.0, 1.0, 1.0)
LIFE_SLOT_HOURS = (0, 7, 10, 12, 14, 18, 20, 22)
QUIET_HOURS_END = 7
DRAFT_TTL_DAYS = 7
MAX_QUANTITY_UNITS = 9_000_000_000_000_000_000
STORY_CHAPTER_HOURS = (0, 24, 48, 72)

@dataclass(frozen=True)
class Settings:
    database_url: str
    token_pepper: str
    phone_key: str
    environment: str = 'development'
    media_driver: str = 'local'
    media_root: Path = Path('.local/media')
    dev_auth: bool = False

    @classmethod
    def from_env(cls):
        result = cls(os.environ['DATABASE_URL'], os.environ['TOKEN_PEPPER'], os.environ['PHONE_ENCRYPTION_KEY'],
                     os.getenv('APP_ENV', 'development'), os.getenv('MEDIA_DRIVER', 'local'),
                     Path(os.getenv('MEDIA_ROOT', '.local/media')), os.getenv('DEV_AUTH_ENABLED') == 'true')
        if len(result.token_pepper) < 32:
            raise RuntimeError('TOKEN_PEPPER must contain at least 32 characters')
        if result.environment == 'production' and (result.dev_auth or result.media_driver != 's3'):
            raise RuntimeError('Production requires S3 and disables development authentication')
        return result
