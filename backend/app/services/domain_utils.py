"""Shared domain normalization and local-target helpers."""

from __future__ import annotations

import ipaddress


def normalize_domain(value: str | None) -> str | None:
    """Strip scheme, whitespace, and path segments from a configured host/domain."""
    if not value:
        return None
    domain = value.strip().lower()
    domain = domain.replace("http://", "").replace("https://", "")
    domain = domain.split("/", 1)[0]
    return domain or None


def is_local_target(host: str) -> bool:
    """Return True for localhost, raw IP addresses, and reserved local TLDs."""
    if not host:
        return False
    if host == "localhost":
        return True
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        return host.endswith((".localhost", ".local", ".internal", ".home.arpa"))


def normalize_base_domain(value: str | None) -> str | None:
    """Return a subdomain-capable base domain, or None for localhost/IP targets."""
    domain = normalize_domain(value)
    if not domain or domain == "localhost":
        return None
    try:
        ipaddress.ip_address(domain)
        return None
    except ValueError:
        return domain
