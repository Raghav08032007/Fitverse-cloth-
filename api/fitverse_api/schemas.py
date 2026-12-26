import re
from typing import Literal
import unicodedata

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

_HAS_LETTER = re.compile(r"[^\W\d_]")  # any script's letters, not only English
_HAS_DIGIT = re.compile(r"\d")


def _clean_name(v: str) -> str:
    v = unicodedata.normalize("NFC", v).strip()
    v = re.sub(r"\s+", " ", v)
    # ZWJ / ZWNJ are part of how some Tamil and Hindi words are written, so they are allowed
    if any(unicodedata.category(c).startswith("C") and c not in "‌‍" for c in v):
        raise ValueError("Name can't contain hidden or control characters.")
    if not v:
        raise ValueError("Please tell us your name.")
    return v


class _Strict(BaseModel):
    model_config = ConfigDict(extra="ignore", str_max_length=500)


class SignupIn(_Strict):
    name: str = Field(min_length=1, max_length=80)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    acceptPrivacy: bool
    language: Literal["en", "ta", "hi", "te", "kn", "ml"] | None = None

    _name = field_validator("name")(_clean_name)

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        return v.strip().lower()

    @field_validator("password")
    @classmethod
    def _password(cls, v: str) -> str:
        if not (_HAS_LETTER.search(v) and _HAS_DIGIT.search(v)):
            raise ValueError("Use at least one letter and one number.")
        return v

    @field_validator("acceptPrivacy")
    @classmethod
    def _consent(cls, v: bool) -> bool:
        if v is not True:
            raise ValueError("Please accept the privacy promise to continue.")
        return v


class LoginIn(_Strict):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        return v.strip().lower()


class ProfileUpdateIn(_Strict):
    name: str | None = Field(None, min_length=1, max_length=80)
    language: Literal["en", "ta", "hi", "te", "kn", "ml"] | None = None

    @field_validator("name")
    @classmethod
    def _name(cls, v: str | None) -> str | None:
        return None if v is None else _clean_name(v)


class DeleteAccountIn(_Strict):
    password: str = Field(min_length=1, max_length=128)


class ForgotIn(_Strict):
    email: EmailStr

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        return v.strip().lower()


class ResetIn(_Strict):
    token: str = Field(min_length=10, max_length=400)
    password: str = Field(min_length=8, max_length=128)

    @field_validator("password")
    @classmethod
    def _password(cls, v: str) -> str:
        if not (_HAS_LETTER.search(v) and _HAS_DIGIT.search(v)):
            raise ValueError("Use at least one letter and one number.")
        return v
