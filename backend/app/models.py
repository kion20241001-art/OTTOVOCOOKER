from typing import Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, AwareDatetime

class StrictModel(BaseModel):
    model_config=ConfigDict(extra='forbid')

class Operation(StrictModel):
    operation_id: UUID

class DevLogin(StrictModel):
    user_id: UUID

class Refresh(StrictModel):
    refresh_token: str=Field(min_length=32,max_length=256)

class Sms(StrictModel):
    phone: str=Field(pattern=r'^\+[1-9][0-9]{6,14}$')
    purpose: Literal['login']='login'

class Login(Sms):
    code: str=Field(pattern=r'^\d{6}$')
    consent_version: str=Field(min_length=1,max_length=40)

class Challenge(StrictModel):
    card_reference: str=Field(min_length=16,max_length=256)

class Verify(StrictModel):
    challenge_id: UUID
    proof: str=Field(min_length=16,max_length=1024)

class Activate(Operation):
    verification_token: str=Field(min_length=32,max_length=256)

class PantryCreate(Operation):
    name: str=Field(min_length=1,max_length=100)
    quantity: str=Field(pattern=r'^\d{1,19}(\.0+)?$')
    unit: Literal['mg','ml','count']

class Adjustment(Operation):
    item_id: UUID
    ledger_type: Literal['inbound','usage','loss','correction']
    quantity: str=Field(pattern=r'^-?\d{1,19}(\.0+)?$')
    unit: Literal['mg','ml','count']
    expected_version: int=Field(ge=0)
    reason: str=Field(min_length=1,max_length=200)

class MealCreate(Operation):
    media_id: UUID|None=None
    eaten_at: AwareDatetime
    expected_quantities: list[dict]=Field(default_factory=list,max_length=100)

class UsageItem(StrictModel):
    item_id: UUID
    quantity: str=Field(pattern=r'^\d{1,19}(\.0+)?$')
    unit: Literal['mg','ml','count']
    expected_version: int=Field(ge=0)

class Usage(Operation):
    expected_usage_version: int=Field(ge=0)
    quantities: list[UsageItem]=Field(max_length=100)

class Upload(Operation):
    purpose: Literal['meal','receipt','memory']
    bytes: int=Field(gt=0,le=20*1024*1024)
    sha256: str=Field(pattern=r'^[a-f0-9]{64}$')
    declared_content_type: str=Field(max_length=100)  # Metadata only; never used as validation proof.

class Generate(StrictModel):
    media_id: UUID
    memory_id: UUID
    kind: Literal['photo_sanitize']='photo_sanitize'

class Note(Operation):
    character_id: UUID
    body: str=Field(min_length=1,max_length=2000)

class Version(StrictModel):
    expected_version: int=Field(ge=0)

class Empty(StrictModel): pass
