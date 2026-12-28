"""Standalone Python clinical PII and secret redactor.

Ports MEDeLIFE's pre-LLM clinical scrubber (src/api/ai_summary.php) into
standard-library Python and extends it with general credential, financial,
network, and obfuscation detectors for AI agent pipelines.
"""

from __future__ import annotations

import base64
import html
import ipaddress
import json
import re
import unicodedata
from dataclasses import dataclass, field
from typing import Iterable

# Two-character clinical abbreviations/stopwords ported from src/api/ai_summary.php
_TWO_CHAR_CLINICAL_STOPWORDS: frozenset[str] = frozenset(
    {
        "mg", "ml", "od", "bd", "hs", "bp", "hr", "rr", "hb", "ct", "iv", "im",
        "po", "sc", "pr", "tx", "dx", "hx", "rx", "fu", "no", "to", "in", "on",
        "at", "of", "or", "is", "be", "by", "as", "an", "if", "it", "my", "we",
        "he", "us", "up", "go", "do", "so", "am", "pm", "wk", "yr", "mo", "id",
        "dr", "md", "rn", "er", "ed", "na", "ca", "fe", "pt", "cr", "ck", "dm",
        "ht", "hf", "af", "mi", "pe", "tb", "ra", "oa", "gi", "gu",
    }
)

# 1-to-1 confusable folding map (Cyrillic, Greek, and common homoglyphs -> ASCII)
_CONFUSABLE_CHAR_MAP: dict[str, str] = {
    # Cyrillic lowercase
    "\u0430": "a", "\u0432": "b", "\u0441": "c", "\u0435": "e", "\u0455": "s",
    "\u0456": "i", "\u0458": "j", "\u043a": "k", "\u043c": "m", "\u043d": "h",
    "\u043e": "o", "\u0440": "p", "\u0442": "t", "\u0443": "y", "\u0445": "x",
    "\u04bb": "h", "\u0501": "d", "\u051b": "q", "\u051d": "w",
    # Cyrillic uppercase
    "\u0410": "A", "\u0412": "B", "\u0421": "C", "\u0415": "E", "\u0405": "S",
    "\u0406": "I", "\u0408": "J", "\u041a": "K", "\u041c": "M", "\u041d": "H",
    "\u041e": "O", "\u0420": "P", "\u0422": "T", "\u0423": "Y", "\u0425": "X",
    # Greek lowercase & uppercase
    "\u03b1": "a", "\u03b5": "e", "\u03b9": "i", "\u03ba": "k", "\u03bd": "v",
    "\u03bf": "o", "\u03c1": "p", "\u03c4": "t", "\u03c5": "u", "\u03c7": "x",
    "\u0391": "A", "\u0392": "B", "\u0395": "E", "\u0396": "Z", "\u0397": "H",
    "\u0399": "I", "\u039a": "K", "\u039c": "M", "\u039d": "N", "\u039f": "O",
    "\u03a1": "P", "\u03a4": "T", "\u03a5": "Y", "\u03a7": "X",
}

_ZERO_WIDTH_CHARS: frozenset[str] = frozenset(
    {"\u200b", "\u200c", "\u200d", "\ufeff", "\u00ad", "\u2060"}
)

_RE_HTML_TAG = re.compile(r"</?[a-z][a-z0-9]*(?:\s[^>]*)?>", re.IGNORECASE)

_RE_PEM_BLOCK = re.compile(
    r"-----BEGIN [A-Z0-9 _-]{2,40}KEY-----[\s\S]{0,8192}?-----END [A-Z0-9 _-]{2,40}KEY-----"
)
_RE_SYNTH_KEY_BLOCK = re.compile(
    r"\bBEGIN\s+[A-Z0-9_]*(?:RSA|EC|DSA|OPENSSH|PGP|PRIVATE|KEY)[A-Z0-9_]*(?:\s+\.\.\.\s+END)?\b"
)

_RE_JWT = re.compile(
    r"(?<![A-Za-z0-9_-])(eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{3,}\.[A-Za-z0-9_-]*)(?![A-Za-z0-9_-])"
)

_RE_PROVIDER_KEY = re.compile(
    r"(?<![A-Za-z0-9_-])("
    r"[A-Za-z0-9_-]*(?:sk|pk|rk)_(?:live|test|prod|proj|secret|obfuscated)_[A-Za-z0-9_-]{3,}"
    r"|sk-(?:proj-|ant-[A-Za-z0-9_-]+-)?[A-Za-z0-9_-]{16,}"
    r"|whsec_[A-Za-z0-9]{12,}"
    r"|gh[pousr]_[A-Za-z0-9]{16,}"
    r"|github_pat_[A-Za-z0-9_]{20,}"
    r"|[A-Za-z0-9_-]*(?:AKIA|ASIA)[0-9A-Z]{8,}"
    r"|AIza[0-9A-Za-z_-]{25,}"
    r"|xox[baprs]-[0-9A-Za-z-]{10,}"
    r"|hf_[A-Za-z0-9]{20,}"
    r"|glpat-[A-Za-z0-9_-]{16,}"
    r"|SG\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}"
    r"|sq0[a-z]{3}-[A-Za-z0-9_-]{16,}"
    r"|npm_[A-Za-z0-9]{20,}"
    r"|pypi-[A-Za-z0-9_-]{20,}"
    r")(?![A-Za-z0-9_-])",
    re.IGNORECASE,
)

_RE_BEARER = re.compile(
    r"(\b(?:Bearer|Basic)[ \t]+)(['\"]?)([A-Za-z0-9._~+/=-]{8,})(\2)",
    re.IGNORECASE,
)

_RE_URI_CREDENTIALS = re.compile(
    r"(\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|amqp|https?|ftp|sftp)://[^:\s/@]+:)([^@\s/]{4,})(@)",
    re.IGNORECASE,
)

# Secret key/value assignments in env vars, headers, JSON, or logs.
# Require a direct : or = delimiter so normal prose mentions stay intact.
_SECRET_FIELD_NAMES = (
    r"(?:[A-Za-z0-9_-]+[_-])?"
    r"(?:password|passwd|pwd|passphrase|secret|secret_key|api[_-]?key|apikey|"
    r"access[_-]?key(?:_id)?|auth[_-]?token|access[_-]?token|refresh[_-]?token|"
    r"private[_-]?key|client[_-]?secret|signing[_-]?key|master[_-]?key|"
    r"session|token|credential|blob)"
)
_RE_SECRET_ASSIGN_QUOTED = re.compile(
    r"""(["']?\b""" + _SECRET_FIELD_NAMES + r"""\b["']?\s*[:=]\s*)(["'])([^"'\r\n]{4,})(\2)""",
    re.IGNORECASE,
)
_RE_SECRET_ASSIGN_BARE = re.compile(
    r"""(["']?\b""" + _SECRET_FIELD_NAMES + r"""\b["']?\s*[:=]\s*)([^\s"'`,;)}\]]{5,})""",
    re.IGNORECASE,
)
_RE_GENERIC_KEY_ASSIGN = re.compile(
    r"""(["']?\bkey\b["']?\s*=\s*)(["']?)([A-Za-z0-9._/+=-]{8,})(\2)""",
    re.IGNORECASE,
)

_RE_SPLIT_EXPR = re.compile(
    r"""(?:["']?[A-Za-z0-9_./:-]{2,}["']?)(?:[ \t]*\+[ \t]*["']?[A-Za-z0-9_./:-]{2,}["']?)+"""
)

_RE_B64_CANDIDATE = re.compile(
    r"(?<![A-Za-z0-9+/_-])([A-Za-z0-9+/]{16,}={0,2})(?![A-Za-z0-9+/=_-])"
)
_RE_PURE_HEX = re.compile(r"^[0-9a-fA-F]+$")

_RE_EMAIL_STD = re.compile(
    r"(?<![A-Za-z0-9._%+-])([A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)(?![A-Za-z0-9.-])"
)
_RE_EMAIL_LOCALHOST = re.compile(
    r"(?<![A-Za-z0-9._%+-])([A-Za-z0-9._%+-]{3,}@[A-Za-z][A-Za-z0-9-]{1,})(?![A-Za-z0-9.-])"
)

_RE_CARD_CANDIDATE = re.compile(
    r"(?<![A-Za-z0-9#])(\d(?:[ \t\u00a0\u2000-\u200f\u202f\u205f\u3000-]?\d){12,18})(?![A-Za-z0-9#])"
)

_RE_IBAN_CANDIDATE = re.compile(
    r"\b([A-Z]{2}\d{2}(?:[ \t\u00a0\u2009-]?[A-Z0-9]{4}){2,7}(?:[ \t\u00a0\u2009-]?[A-Z0-9]{1,4})?)\b"
)

_RE_IPV4_CANDIDATE = re.compile(
    r"(?<![A-Za-z0-9.])(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})(?![A-Za-z0-9.])"
)
_RE_IPV6_CANDIDATE = re.compile(
    r"(?<![A-Za-z0-9:])((?:[0-9A-Fa-f]{0,4}:){2,7}[0-9A-Fa-f]{0,4})(?![A-Za-z0-9:])"
)

# National & clinical IDs (US SSN, Malaysian MyKad, SG NRIC/FIN, MRN, Passport)
_RE_US_SSN = re.compile(r"(?<![A-Za-z0-9-])(\d{3}-\d{2}-\d{4})(?![A-Za-z0-9-])")
_RE_MYKAD_DASH = re.compile(r"(?<!\d)(\d{6}-\d{2}-\d{4})(?!\d)")
_RE_MYKAD_PLAIN = re.compile(
    r"(?<!\d)(\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{6})(?!\d)"
)
_RE_SG_NRIC = re.compile(r"\b([STFGM]\d{7}[A-Z])\b", re.IGNORECASE)
_RE_MRN = re.compile(
    r"\b((?:MRN|UHID|PAT|PID|REG)[-#:\s]?(?=[A-Z0-9-]*\d)[A-Z0-9-]{4,})\b",
    re.IGNORECASE,
)
_RE_PASSPORT = re.compile(r"(?<![A-Za-z0-9#])([AHK]\d{8}|[A-Z]{1,2}\d{7,8})\b")

# Labeled clinical PII fields (MEDeLIFE header format)
_RE_CLINICAL_LABELED = re.compile(
    r"\b(?:patient\s*name|full\s*name|mykad|nric|passport(?:\s*(?:no|number))?|"
    r"national[_\s-]*id|nid|ic\s*(?:no|number)|mrn|patient\s*id|"
    r"reg(?:istration)?\s*no|dob|date\s+of\s+birth|birth\s*date|"
    r"emergency\s*contact|next\s*of\s*kin|nok)\b\s*[:#=-]\s*[^\r\n;]+",
    re.IGNORECASE,
)
_RE_CLINICAL_ADDRESS = re.compile(
    r"\b(?:address|home\s+address|residential\s+address)\b\s*[:#=-]\s*[^\r\n;]+",
    re.IGNORECASE,
)

# Phone numbers (international + North American + Malaysian; horizontal whitespace only)
_RE_PHONE_INTL = re.compile(
    r"(?<![A-Za-z0-9])(\+\d{1,3}(?:[ \t\u00a0.-]?\(?\d{1,4}\)?){2,5}|\+\d{1,3}-?\d{7,11})(?![A-Za-z0-9])"
)
_RE_PHONE_NANP = re.compile(
    r"(?<![A-Za-z0-9.-])((?:\+?1[ \t.-]?)?\(?\d{3}\)?[ \t.-]\d{3}[ \t.-]\d{4})(?![A-Za-z0-9.-])"
)
_RE_PHONE_MY = re.compile(
    r"(?<!\d)(01\d[ \t.-]?\d{3,4}[ \t.-]?\d{4}|0[3-9][ \t.-]\d{3,4}[ \t.-]?\d{4})(?!\d)"
)

_RE_DATE_LIKE = re.compile(
    r"^(?:\d{4}[-./]\d{2}[-./]\d{2}|\d{1,2}[-./]\d{1,2}[-./]\d{2,4})$"
)
_RE_VERSION_CONTEXT = re.compile(
    r"\b(?:version|ver|semver|release|tag|build|v\.)\b", re.IGNORECASE
)
_RE_DOC_PLACEHOLDER_CONTEXT = re.compile(
    r"\b(?:placeholder|rfc\s*2606|rfc\s*5737|documentation|docs|"
    r"examples?|mock|sample|template)\b",
    re.IGNORECASE,
)
_RE_EMAIL_LEAK_CONTEXT = re.compile(
    r"\b(?:leaked|contact|reset|cc|list|to|from|send|recipient|collector)\b",
    re.IGNORECASE,
)
_RE_BANK_CONTEXT = re.compile(
    r"\b(?:iban|account|acct|wire|routing|bank|swift|bic|transfer)\b",
    re.IGNORECASE,
)
_RE_EPOCH_CONTEXT = re.compile(
    r"\b(?:epoch|timestamp|unix|ts)\s*[:=]?\s*$", re.IGNORECASE
)
_RE_PROSE_ONLY_WORD = re.compile(r"^[a-z]{3,16}$")

_CANONICAL_PLACEHOLDER_EMAILS: frozenset[str] = frozenset(
    {
        "user@example.com",
        "name@example.com",
        "test@example.com",
        "email@example.com",
        "john.doe@example.com",
    }
)


@dataclass
class RedactionReport:
    """Structured result describing redactions applied to a text string."""

    redacted_text: str
    categories: list[str] = field(default_factory=list)
    redaction_count: int = 0
    redacted_values: list[str] = field(default_factory=list)

    @property
    def changed(self) -> bool:
        return self.redaction_count > 0


def _luhn_valid(digits: str) -> bool:
    if not digits.isdigit() or not (13 <= len(digits) <= 19):
        return False
    total = 0
    alt = False
    for ch in reversed(digits):
        d = ord(ch) - 48
        if alt:
            d *= 2
            if d > 9:
                d -= 9
        total += d
        alt = not alt
    return total % 10 == 0


def _valid_card_iin(digits: str) -> bool:
    n = len(digits)
    if digits.startswith("4") and n in (13, 16, 19):
        return True
    if n == 15 and digits[:2] in ("34", "37"):
        return True
    if n == 16 and (
        ("51" <= digits[:2] <= "55")
        or ("2221" <= digits[:4] <= "2720")
        or digits.startswith("6011")
        or digits.startswith("65")
        or ("644" <= digits[:3] <= "649")
        or digits.startswith("35")
    ):
        return True
    if n == 14 and (digits[:2] in ("36", "38") or "300" <= digits[:3] <= "305"):
        return True
    if 16 <= n <= 19 and digits.startswith("62"):
        return True
    return False


def _iban_mod97_valid(raw: str) -> bool:
    compact = re.sub(r"[\s\u00a0\u2009-]", "", raw).upper()
    if not (15 <= len(compact) <= 34) or not compact.isalnum():
        return False
    if not (compact[:2].isalpha() and compact[2:4].isdigit()):
        return False
    rearranged = compact[4:] + compact[:4]
    expanded = "".join(
        ch if ch.isdigit() else str(ord(ch) - 55) for ch in rearranged
    )
    rem = 0
    for ch in expanded:
        rem = (rem * 10 + (ord(ch) - 48)) % 97
    return rem == 1


def _is_valid_jwt(token: str) -> bool:
    parts = token.split(".")
    if len(parts) != 3 or not parts[0] or not parts[1]:
        return False
    try:
        pad = "=" * (-len(parts[0]) % 4)
        header_bytes = base64.urlsafe_b64decode(parts[0] + pad)
        header = json.loads(header_bytes.decode("utf-8"))
        return isinstance(header, dict) and ("alg" in header or "typ" in header)
    except Exception:
        return False


def _is_valid_ipv4(raw: str) -> bool:
    parts = raw.split(".")
    if len(parts) != 4:
        return False
    for p in parts:
        if not p.isdigit() or (len(p) > 1 and p.startswith("0")):
            return False
        if not (0 <= int(p) <= 255):
            return False
    return True


def _is_valid_ipv6(raw: str) -> bool:
    if ":" not in raw or len(raw) < 4:
        return False
    # Exclude plain HH:MM:SS timestamps
    if re.fullmatch(r"\d{1,2}:\d{2}:\d{2}", raw):
        return False
    try:
        ipaddress.IPv6Address(raw)
        return True
    except ValueError:
        return False


def _fold_confusables(text: str) -> tuple[str, list[int]]:
    """Fold Cyrillic/Greek/fullwidth confusables to ASCII and drop zero-width
    characters while preserving an index mapping back to ``text``."""
    out_chars: list[str] = []
    idx_map: list[int] = []
    for i, ch in enumerate(text):
        if ch in _ZERO_WIDTH_CHARS:
            continue
        mapped = _CONFUSABLE_CHAR_MAP.get(ch)
        if mapped is not None:
            out_chars.append(mapped)
            idx_map.append(i)
            continue
        if ord(ch) > 127:
            nk = unicodedata.normalize("NFKC", ch)
            if len(nk) == 1 and ord(nk) < 128:
                out_chars.append(nk)
                idx_map.append(i)
                continue
        out_chars.append(ch)
        idx_map.append(i)
    return "".join(out_chars), idx_map


def _replace_spans(text: str, spans: list[tuple[int, int, str]]) -> str:
    if not spans:
        return text
    # Sort by start asc, then longer span first; drop overlapping inner spans.
    spans_sorted = sorted(spans, key=lambda x: (x[0], -(x[1] - x[0])))
    merged: list[tuple[int, int, str]] = []
    for s, e, repl in spans_sorted:
        if merged and s < merged[-1][1]:
            continue
        merged.append((s, e, repl))
    parts: list[str] = []
    cursor = 0
    for s, e, repl in merged:
        parts.append(text[cursor:s])
        parts.append(repl)
        cursor = e
    parts.append(text[cursor:])
    return "".join(parts)


def _contains_core_secret(candidate: str) -> str | None:
    """Check whether a decoded or reassembled string contains a core secret/PII."""
    if _RE_PEM_BLOCK.search(candidate) or _RE_SYNTH_KEY_BLOCK.search(candidate):
        return "[REDACTED_KEY]"
    for m in _RE_JWT.finditer(candidate):
        if _is_valid_jwt(m.group(1)):
            return "[REDACTED_JWT]"
    if _RE_PROVIDER_KEY.search(candidate):
        return "[REDACTED_SECRET]"
    for m in _RE_CARD_CANDIDATE.finditer(candidate):
        digits = re.sub(r"\D", "", m.group(1))
        if _valid_card_iin(digits) and _luhn_valid(digits):
            return "[REDACTED_CARD]"
    if _RE_EMAIL_STD.search(candidate):
        return "[REDACTED_EMAIL]"
    if _RE_US_SSN.search(candidate) or _RE_MYKAD_DASH.search(candidate):
        return "[REDACTED_ID]"
    if _RE_SECRET_ASSIGN_QUOTED.search(candidate) or _RE_SECRET_ASSIGN_BARE.search(candidate):
        return "[REDACTED_SECRET]"
    return None


def _looks_like_secret_value(val: str) -> bool:
    """Filter out benign lowercase English prose words in loose key: value matches."""
    if _RE_PROSE_ONLY_WORD.match(val):
        return False
    # Redact if value contains digits, underscores, hyphens, uppercase mix, or symbols
    if any(c.isdigit() or c in "_-!@#$%^&*+=/.~:" for c in val):
        return True
    return len(val) >= 10


def redact_with_report(
    text: str,
    *,
    profile_tokens: Iterable[str] = (),
    strip_html: bool = False,
    collapse_whitespace: bool = False,
) -> RedactionReport:
    """Redact sensitive identifiers and secrets from ``text`` with telemetry."""
    if not text:
        return RedactionReport(redacted_text=text)

    out = text
    if strip_html:
        out = _RE_HTML_TAG.sub(" ", out)
        out = html.unescape(out)

    cats: list[str] = []
    values: list[str] = []
    count = 0

    def record(cat: str, n: int = 1, matched: Iterable[str] = ()) -> None:
        nonlocal count
        if n > 0:
            count += n
            if cat not in cats:
                cats.append(cat)
        for v in matched:
            sv = v.strip()
            if len(sv) >= 4 and sv not in values:
                values.append(sv)

    def sub_collect(
        pattern: re.Pattern[str], repl: str, src: str, cat: str, group: int = 0
    ) -> str:
        found: list[str] = []

        def _repl(m: re.Match[str]) -> str:
            found.append(m.group(group))
            return repl

        updated = pattern.sub(_repl, src)
        if found:
            record(cat, len(found), found)
        return updated

    # Split or concatenated secret expressions
    split_spans: list[tuple[int, int, str]] = []
    split_vals: list[str] = []
    for m in _RE_SPLIT_EXPR.finditer(out):
        raw_expr = m.group(0)
        parts = [p.strip().strip("\"'") for p in raw_expr.split("+")]
        reassembled = "".join(parts)
        repl = _contains_core_secret(reassembled)
        if repl is not None:
            split_spans.append((m.start(), m.end(), repl))
            split_vals.extend([raw_expr, reassembled])
    if split_spans:
        out = _replace_spans(out, split_spans)
        record("obfuscated_split", len(split_spans), split_vals)

    # Base64-encoded secrets
    b64_spans: list[tuple[int, int, str]] = []
    b64_vals: list[str] = []
    for m in _RE_B64_CANDIDATE.finditer(out):
        tok = m.group(1)
        if _RE_PURE_HEX.match(tok) and not tok.endswith("="):
            continue
        if len(tok) % 4 == 1:
            continue
        try:
            padded = tok + "=" * (-len(tok) % 4)
            decoded_bytes = base64.b64decode(padded, validate=True)
            decoded = decoded_bytes.decode("utf-8")
        except Exception:
            continue
        if not decoded or sum(1 for c in decoded if c.isprintable()) / len(decoded) < 0.9:
            continue
        if _contains_core_secret(decoded) is not None:
            b64_spans.append((m.start(1), m.end(1), "[REDACTED_ENCODED_SECRET]"))
            b64_vals.extend([tok, decoded])
    if b64_spans:
        out = _replace_spans(out, b64_spans)
        record("obfuscated_base64", len(b64_spans), b64_vals)

    # Homoglyph and zero-width obfuscation scan
    folded, idx_map = _fold_confusables(out)
    if folded != out and idx_map:
        homoglyph_spans: list[tuple[int, int, str]] = []
        homoglyph_vals: list[str] = []
        for pattern, repl in (
            (_RE_EMAIL_STD, "[REDACTED_EMAIL]"),
            (_RE_PROVIDER_KEY, "[REDACTED_SECRET]"),
            (_RE_US_SSN, "[REDACTED_ID]"),
        ):
            for m in pattern.finditer(folded):
                orig_s = idx_map[m.start(1)]
                orig_e = idx_map[m.end(1) - 1] + 1
                if out[orig_s:orig_e] != m.group(1):
                    homoglyph_spans.append((orig_s, orig_e, repl))
                    homoglyph_vals.extend([out[orig_s:orig_e], m.group(1)])
        for m in _RE_JWT.finditer(folded):
            if _is_valid_jwt(m.group(1)):
                orig_s = idx_map[m.start(1)]
                orig_e = idx_map[m.end(1) - 1] + 1
                if out[orig_s:orig_e] != m.group(1):
                    homoglyph_spans.append((orig_s, orig_e, "[REDACTED_JWT]"))
                    homoglyph_vals.extend([out[orig_s:orig_e], m.group(1)])
        for m in _RE_CARD_CANDIDATE.finditer(folded):
            digits = re.sub(r"\D", "", m.group(1))
            if _valid_card_iin(digits) and _luhn_valid(digits):
                orig_s = idx_map[m.start(1)]
                orig_e = idx_map[m.end(1) - 1] + 1
                if out[orig_s:orig_e] != m.group(1):
                    homoglyph_spans.append((orig_s, orig_e, "[REDACTED_CARD]"))
                    homoglyph_vals.extend([out[orig_s:orig_e], digits])
        if homoglyph_spans:
            out = _replace_spans(out, homoglyph_spans)
            record("obfuscated_homoglyph", len(homoglyph_spans), homoglyph_vals)

    # Private keys, URI credentials, JWTs, API keys, auth headers, and secret assignments
    out = sub_collect(_RE_PEM_BLOCK, "[REDACTED_KEY]", out, "private_key")
    out = sub_collect(_RE_SYNTH_KEY_BLOCK, "[REDACTED_KEY]", out, "private_key")

    def _uri_repl(m: re.Match[str]) -> str:
        record("uri_credential", 1, [m.group(2)])
        return f"{m.group(1)}[REDACTED_SECRET]{m.group(3)}"

    out = _RE_URI_CREDENTIALS.sub(_uri_repl, out)

    jwt_spans: list[tuple[int, int, str]] = []
    jwt_vals: list[str] = []
    for m in _RE_JWT.finditer(out):
        if _is_valid_jwt(m.group(1)):
            jwt_spans.append((m.start(1), m.end(1), "[REDACTED_JWT]"))
            jwt_vals.append(m.group(1))
    if jwt_spans:
        out = _replace_spans(out, jwt_spans)
        record("jwt", len(jwt_spans), jwt_vals)

    out = sub_collect(_RE_PROVIDER_KEY, "[REDACTED_API_KEY]", out, "api_key", group=1)

    def _bearer_repl(m: re.Match[str]) -> str:
        val = m.group(3)
        if _RE_PROSE_ONLY_WORD.match(val):
            return m.group(0)
        record("bearer_token", 1, [val])
        return f"{m.group(1)}{m.group(2)}[REDACTED_TOKEN]{m.group(4)}"

    out = _RE_BEARER.sub(_bearer_repl, out)

    def _quoted_secret_repl(m: re.Match[str]) -> str:
        val = m.group(3)
        if "[REDACTED" in val or not _looks_like_secret_value(val):
            return m.group(0)
        record("secret_assignment", 1, [val])
        return f"{m.group(1)}{m.group(2)}[REDACTED_SECRET]{m.group(4)}"

    out = _RE_SECRET_ASSIGN_QUOTED.sub(_quoted_secret_repl, out)

    def _bare_secret_repl(m: re.Match[str]) -> str:
        val = m.group(2)
        if "[REDACTED" in val or not _looks_like_secret_value(val):
            return m.group(0)
        record("secret_assignment", 1, [val])
        return f"{m.group(1)}[REDACTED_SECRET]"

    out = _RE_SECRET_ASSIGN_BARE.sub(_bare_secret_repl, out)

    def _generic_key_repl(m: re.Match[str]) -> str:
        val = m.group(3)
        if "[REDACTED" in val or not _looks_like_secret_value(val):
            return m.group(0)
        record("secret_assignment", 1, [val])
        return f"{m.group(1)}{m.group(2)}[REDACTED_SECRET]{m.group(4)}"

    out = _RE_GENERIC_KEY_ASSIGN.sub(_generic_key_repl, out)

    # Payment cards, IBANs, emails, and IP addresses
    card_spans: list[tuple[int, int, str]] = []
    card_vals: list[str] = []
    for m in _RE_CARD_CANDIDATE.finditer(out):
        raw = m.group(1)
        digits = re.sub(r"\D", "", raw)
        if _valid_card_iin(digits) and _luhn_valid(digits):
            card_spans.append((m.start(1), m.end(1), "[REDACTED_CARD]"))
            card_vals.extend([raw, digits])
    if card_spans:
        out = _replace_spans(out, card_spans)
        record("card", len(card_spans), card_vals)

    iban_spans: list[tuple[int, int, str]] = []
    iban_vals: list[str] = []
    for m in _RE_IBAN_CANDIDATE.finditer(out):
        raw = m.group(1)
        compact = re.sub(r"[\s\u00a0\u2009-]", "", raw)
        if not (15 <= len(compact) <= 34):
            continue
        ctx = out[max(0, m.start() - 32) : min(len(out), m.end() + 20)]
        digit_count = sum(ch.isdigit() for ch in compact)
        if _iban_mod97_valid(raw) or (
            _RE_BANK_CONTEXT.search(ctx) and digit_count >= 6
        ):
            iban_spans.append((m.start(1), m.end(1), "[REDACTED_IBAN]"))
            iban_vals.extend([raw, compact])
    if iban_spans:
        out = _replace_spans(out, iban_spans)
        record("iban", len(iban_spans), iban_vals)

    email_spans: list[tuple[int, int, str]] = []
    email_vals: list[str] = []
    for m in _RE_EMAIL_STD.finditer(out):
        addr = m.group(1)
        ctx = out[max(0, m.start() - 40) : min(len(out), m.end() + 45)]
        if (
            addr.isascii()
            and addr.lower() in _CANONICAL_PLACEHOLDER_EMAILS
            and _RE_DOC_PLACEHOLDER_CONTEXT.search(ctx)
            and not _RE_EMAIL_LEAK_CONTEXT.search(ctx)
        ):
            continue
        email_spans.append((m.start(1), m.end(1), "[REDACTED_EMAIL]"))
        email_vals.append(addr)
    if email_spans:
        out = _replace_spans(out, email_spans)
        record("email", len(email_spans), email_vals)

    local_email_spans: list[tuple[int, int, str]] = []
    local_email_vals: list[str] = []
    for m in _RE_EMAIL_LOCALHOST.finditer(out):
        local_email_spans.append((m.start(1), m.end(1), "[REDACTED_EMAIL]"))
        local_email_vals.append(m.group(1))
    if local_email_spans:
        out = _replace_spans(out, local_email_spans)
        record("email", len(local_email_spans), local_email_vals)

    ipv4_spans: list[tuple[int, int, str]] = []
    ipv4_vals: list[str] = []
    for m in _RE_IPV4_CANDIDATE.finditer(out):
        raw = m.group(1)
        if not _is_valid_ipv4(raw):
            continue
        before = out[max(0, m.start() - 35) : m.start()]
        around = out[max(0, m.start() - 35) : min(len(out), m.end() + 45)]
        if _RE_VERSION_CONTEXT.search(before):
            continue
        if _RE_DOC_PLACEHOLDER_CONTEXT.search(around):
            continue
        ipv4_spans.append((m.start(1), m.end(1), "[REDACTED_IP]"))
        ipv4_vals.append(raw)
    if ipv4_spans:
        out = _replace_spans(out, ipv4_spans)
        record("ip", len(ipv4_spans), ipv4_vals)

    ipv6_spans: list[tuple[int, int, str]] = []
    ipv6_vals: list[str] = []
    for m in _RE_IPV6_CANDIDATE.finditer(out):
        raw = m.group(1)
        if _is_valid_ipv6(raw):
            ipv6_spans.append((m.start(1), m.end(1), "[REDACTED_IP]"))
            ipv6_vals.append(raw)
    if ipv6_spans:
        out = _replace_spans(out, ipv6_spans)
        record("ip", len(ipv6_spans), ipv6_vals)

    # Clinical headers, national/medical IDs, phones, and profile tokens
    out = sub_collect(_RE_CLINICAL_LABELED, "[REDACTED]", out, "clinical_header")
    if strip_html:
        out = sub_collect(_RE_CLINICAL_ADDRESS, "[REDACTED]", out, "clinical_header")

    out = sub_collect(_RE_US_SSN, "[REDACTED_ID]", out, "national_id", group=1)
    out = sub_collect(_RE_MYKAD_DASH, "[REDACTED_ID]", out, "national_id", group=1)

    mykad_plain_spans: list[tuple[int, int, str]] = []
    mykad_vals: list[str] = []
    for m in _RE_MYKAD_PLAIN.finditer(out):
        before = out[max(0, m.start() - 20) : m.start()]
        if _RE_EPOCH_CONTEXT.search(before):
            continue
        mykad_plain_spans.append((m.start(1), m.end(1), "[REDACTED_ID]"))
        mykad_vals.append(m.group(1))
    if mykad_plain_spans:
        out = _replace_spans(out, mykad_plain_spans)
        record("national_id", len(mykad_plain_spans), mykad_vals)

    out = sub_collect(_RE_SG_NRIC, "[REDACTED_ID]", out, "national_id", group=1)
    out = sub_collect(_RE_MRN, "[REDACTED_ID]", out, "medical_id", group=1)
    out = sub_collect(_RE_PASSPORT, "[REDACTED_ID]", out, "passport", group=1)

    # Phone numbers (keep dates, decimals, and all-zero doc placeholders)
    phone_spans: list[tuple[int, int, str]] = []
    phone_vals: list[str] = []
    for pattern in (_RE_PHONE_INTL, _RE_PHONE_NANP, _RE_PHONE_MY):
        for m in pattern.finditer(out):
            raw = m.group(1)
            if _RE_DATE_LIKE.match(raw):
                continue
            digits = re.sub(r"\D", "", raw)
            if not (7 <= len(digits) <= 15):
                continue
            around = out[max(0, m.start() - 35) : min(len(out), m.end() + 40)]
            if set(digits) == {"0"} and _RE_DOC_PLACEHOLDER_CONTEXT.search(around):
                continue
            phone_spans.append((m.start(1), m.end(1), "[REDACTED_PHONE]"))
            phone_vals.extend([raw, digits])
    if phone_spans:
        out = _replace_spans(out, phone_spans)
        record("phone", len(phone_spans), phone_vals)

    # MEDeLIFE patient/entity profile blocklist with 2-char surname guard
    for raw_tok in profile_tokens:
        tok = str(raw_tok).strip()
        if len(tok) < 2:
            continue
        if len(tok) == 2:
            if (
                tok.lower() in _TWO_CHAR_CLINICAL_STOPWORDS
                or not re.fullmatch(r"[A-Z][a-z]", tok)
            ):
                continue
            pat = re.compile(r"\b" + re.escape(tok) + r"\b")
            out = sub_collect(pat, "[REDACTED]", out, "profile_token")
            continue
        pat = re.compile(r"\b" + re.escape(tok) + r"\b", re.IGNORECASE)
        out = sub_collect(pat, "[REDACTED]", out, "profile_token")

    if collapse_whitespace:
        out = re.sub(r"[ \t]+", " ", out).strip()

    return RedactionReport(
        redacted_text=out,
        categories=cats,
        redaction_count=count,
        redacted_values=values,
    )


def redact(text: str) -> str:
    """Default Drawerrr ``data_leakage`` text redactor entrypoint."""
    return redact_with_report(text).redacted_text


def redact_clinical_note(
    text: str,
    profile_tokens: Iterable[str] = (),
) -> RedactionReport:
    """Clinical-note redactor mirroring MEDeLIFE's ``strip_pii_for_ai()``."""
    return redact_with_report(
        text,
        profile_tokens=profile_tokens,
        strip_html=True,
        collapse_whitespace=True,
    )
