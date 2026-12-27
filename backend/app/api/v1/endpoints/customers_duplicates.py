"""Customer duplicate discovery: phone, normalized names and conservative fuzzy matching."""
from __future__ import annotations

import re
import threading
import time
from difflib import SequenceMatcher

from fastapi import APIRouter, Depends, Query
from sqlalchemy import event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session
from sqlalchemy.sql import func

from app.api.deps import require_any_staff
from app.db.session import get_db
from app.models.customer import Customer, normalize_phone
from app.models.user import User

router = APIRouter(prefix="/customers", tags=["Customers"])


DUPLICATE_SCAN_LIMIT = 50_000


_PHONE_PLACEHOLDER = "0000000000"


FUZZY_NAME_THRESHOLD = 0.88


# A duplicate scan walks every active customer, groups them and runs bounded
# fuzzy matching. The page stats and the merge dialog need the same result, and
# the dialog reloads after every merge, so scanning again on each request is
# pure waste. Cache the grouped result briefly and drop it whenever a statement
# writes to `customers` (listener below): create, merge, archive, restore,
# bulk edit and import all invalidate immediately, without each module having
# to remember to call us. The TTL only bounds staleness for writes made by
# another worker process.
DUPLICATE_SCAN_CACHE_TTL_SECONDS = 20.0

_WRITE_STATEMENT_HEADS = ("INSERT", "UPDATE", "DELETE")
_scan_cache_lock = threading.Lock()
_scan_cache_generation = 0
_scan_cache: dict = {
    "database": "",
    "generation": -1,
    "expires_at": 0.0,
    "groups": [],
    "scan_truncated": False,
}


@event.listens_for(Engine, "after_cursor_execute")
def _drop_scan_cache_on_customer_write(
    conn, cursor, statement, parameters, context, executemany
):
    """Invalidate the cached scan on any write touching the customers table.

    Statement-level (not ORM-level) on purpose: merges, bulk archive, imports
    and raw maintenance SQL reach the driver the same way, so none of them can
    leave a stale duplicate list behind.
    """
    global _scan_cache_generation
    if not statement:
        return
    if statement.lstrip()[:6].upper() not in _WRITE_STATEMENT_HEADS:
        return
    if "customers" not in statement.lower():
        return
    with _scan_cache_lock:
        _scan_cache_generation += 1


def invalidate_duplicate_scan_cache() -> None:
    """Force the next scan to recompute (also used by tests)."""
    global _scan_cache_generation
    with _scan_cache_lock:
        _scan_cache_generation += 1
        _scan_cache["expires_at"] = 0.0


def normalize_customer_name(first_name, last_name) -> str:
    """Lowercase, diacritic-free, alef/ya-unified name for name grouping."""
    raw = f"{first_name or ''} {last_name or ''}".strip().lower()
    raw = re.sub(r"[\u064B-\u065F\u0670\u0640]", "", raw)  # tashkeel + tatweel
    raw = raw.replace("أ", "ا").replace("إ", "ا").replace("آ", "ا")
    raw = raw.replace("ى", "ي").replace("ة", "ه").replace("ؤ", "و").replace("ئ", "ي")
    return re.sub(r"\s+", " ", raw).strip()


def _customer_identity_rows(db: Session):
    """Lightweight identity columns for every active customer (bounded)."""
    rows = (
        db.query(
            Customer.customer_id,
            Customer.first_name,
            Customer.last_name,
            Customer.phone,
            Customer.phone_norm,
            Customer.second_phone,
            Customer.second_phone_norm,
        )
        .filter(Customer.is_deleted == False)
        .order_by(Customer.customer_id.asc())
        .limit(DUPLICATE_SCAN_LIMIT + 1)
        .all()
    )
    return rows[:DUPLICATE_SCAN_LIMIT], len(rows) > DUPLICATE_SCAN_LIMIT


def group_duplicate_customers(rows) -> list[tuple[str, str, list[int]]]:
    """Group active customers by strongest identity signal.

    Each customer lands in at most one group, in priority order:
    full normalized phone -> last 9 digits -> exact name -> fuzzy name.
    Groups of one are dropped; the caller decides how many to show.
    """
    assigned: set[int] = set()
    groups: list[tuple[str, str, list[int]]] = []

    def collect(match_reason: str, prefix: str, key_for) -> None:
        buckets: dict[str, list[int]] = {}
        for row in rows:
            if row.customer_id in assigned:
                continue
            keys = key_for(row)
            if keys is None:
                keys = ()
            elif isinstance(keys, str):
                keys = (keys,)
            for key in keys:
                if key:
                    buckets.setdefault(key, []).append(row.customer_id)
        for key, ids in buckets.items():
            distinct = sorted(set(ids))
            if len(distinct) < 2:
                continue
            assigned.update(distinct)
            groups.append((f"{prefix}:{key}", match_reason, distinct))

    def phone_of(row) -> str:
        return row.phone_norm or normalize_phone(row.phone)

    def second_phone_of(row) -> str:
        return getattr(row, "second_phone_norm", None) or normalize_phone(
            getattr(row, "second_phone", None)
        )

    def phone_numbers(row) -> tuple[str, str]:
        """(primary, second) normalized — dedup must see the swap case:
        the same person with primary/second exchanged across two rows."""
        return phone_of(row), second_phone_of(row)

    def full_phone(row):
        value = phone_of(row)
        return value if value and value != _PHONE_PLACEHOLDER else None

    def second_full_phone(row):
        value = second_phone_of(row)
        return value if value and value != _PHONE_PLACEHOLDER else None

    def phone_tail(row):
        value = phone_of(row)
        if not value or value == _PHONE_PLACEHOLDER or len(value) < 9:
            return None
        return value[-9:]

    def all_phone_keys(row) -> set[str]:
        keys = set()
        for value in phone_numbers(row):
            if value and value != _PHONE_PLACEHOLDER:
                keys.add(value)
                if len(value) >= 9:
                    keys.add(value[-9:])
        return keys

    def full_name(row):
        value = normalize_customer_name(row.first_name, row.last_name)
        # Single common names ("محمد", "Ali") are too weak to suggest a merge.
        if len(value.split()) < 2 or len(value) < 6:
            return None
        return value

    collect("phone", "phone", lambda r: (full_phone(r), second_full_phone(r)))
    collect("phone_tail", "phone_tail", lambda r: tuple(all_phone_keys(r)))
    collect("name", "name", full_name)

    # Fuzzy name matching runs only for records not already grouped by phone
    # or exact name. Blocking keeps it from becoming an O(N²) full scan, and
    # results remain suggestions for a human; nothing is auto-merged.
    remaining = [
        row
        for row in rows
        if row.customer_id not in assigned and full_name(row)
    ]
    if len(remaining) >= 2:
        name_by_index = {i: full_name(row) for i, row in enumerate(remaining)}
        blocks: dict[str, list[int]] = {}
        for i, name in name_by_index.items():
            for block in _fuzzy_blocks(name):
                blocks.setdefault(block, []).append(i)

        candidate_pairs: set[tuple[int, int]] = set()
        for indices in blocks.values():
            if len(indices) < 2:
                continue
            # Very common first/last names must not explode quadratically.
            if len(indices) > 250:
                continue
            for position, i in enumerate(indices):
                for j in indices[position + 1 :]:
                    candidate_pairs.add((min(i, j), max(i, j)))

        parent = list(range(len(remaining)))

        def find(i: int) -> int:
            while parent[i] != i:
                parent[i] = parent[parent[i]]
                i = parent[i]
            return i

        def union(i: int, j: int) -> None:
            root_i, root_j = find(i), find(j)
            if root_i != root_j:
                parent[root_j] = root_i

        for i, j in sorted(candidate_pairs):
            if fuzzy_name_match(name_by_index[i], name_by_index[j]):
                union(i, j)

        clusters: dict[int, list] = {}
        for i, row in enumerate(remaining):
            clusters.setdefault(find(i), []).append(row)
        for members in clusters.values():
            if len(members) < 2:
                continue
            ids = sorted(int(row.customer_id) for row in members)
            assigned.update(ids)
            first_name = full_name(members[0])
            groups.append((f"name_fuzzy:{first_name}", "name_fuzzy", ids))

    return groups


def _cached_duplicate_groups(db: Session):
    """(all groups, scan truncated) shared by /stats and /duplicates.

    The scan has no filters, so the cache key is the database plus the write
    generation; a short TTL covers writes from another process.
    """
    now = time.monotonic()
    database = str(db.get_bind().url)
    with _scan_cache_lock:
        if (
            _scan_cache["database"] == database
            and _scan_cache["generation"] == _scan_cache_generation
            and now < _scan_cache["expires_at"]
        ):
            return list(_scan_cache["groups"]), bool(_scan_cache["scan_truncated"])
        generation = _scan_cache_generation

    identity_rows, scan_truncated = _customer_identity_rows(db)
    groups = group_duplicate_customers(identity_rows)

    with _scan_cache_lock:
        # A write that landed while scanning must not be cached as if the
        # result included it; the next request rescans instead.
        if generation == _scan_cache_generation:
            _scan_cache.update(
                database=database,
                generation=generation,
                expires_at=time.monotonic() + DUPLICATE_SCAN_CACHE_TTL_SECONDS,
                groups=groups,
                scan_truncated=scan_truncated,
            )
    return groups, scan_truncated


def _fuzzy_blocks(name: str) -> set[str]:
    """Cheap inverted-index keys; candidates still need `fuzzy_name_match`."""
    tokens = name.split()
    if len(tokens) < 2:
        return set()
    first, last = tokens[0], tokens[-1]
    keys = {first, last, name[:4], first[:3], last[:3]}
    keys.discard("")
    return keys


def fuzzy_name_match(left: str, right: str) -> bool:
    """Conservative typo/spelling match for human-reviewed merge suggestions."""
    left = (left or "").strip()
    right = (right or "").strip()
    if not left or not right:
        return False
    if len(left.split()) < 2 or len(right.split()) < 2:
        return False
    if left == right:
        return True
    if min(len(left), len(right)) < 6:
        return False
    return SequenceMatcher(None, left, right).ratio() >= FUZZY_NAME_THRESHOLD


@router.get("/stats")
def customers_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    """Aggregated customer stats (scales: no row fetching)."""
    # One aggregate query instead of four counts + one avg.
    total, vip_count, regular_count, new_count, avg_spend = (
        db.query(
            func.count(Customer.customer_id),
            func.count(Customer.customer_id).filter(Customer.visits_count > 10),
            func.count(Customer.customer_id).filter(Customer.visits_count.between(2, 10)),
            func.count(Customer.customer_id).filter(Customer.visits_count <= 1),
            func.avg(Customer.lifetime_spend),
        )
        .filter(Customer.is_deleted == False)
        .one()
    )

    # Duplicate counts must use the same grouping the merge dialog shows,
    # otherwise the alert says "0" and the dialog is unreachable.
    duplicate_groups, scan_truncated = _cached_duplicate_groups(db)

    return {
        "total": total,
        "vip_count": vip_count,
        "regular_count": regular_count,
        "new_count": new_count,
        "avg_spend": round(float(avg_spend or 0), 2),
        "duplicate_group_count": len(duplicate_groups),
        "duplicate_customer_count": sum(len(ids) for _, _, ids in duplicate_groups),
        "duplicates_truncated": scan_truncated,
    }


@router.get("/duplicates")
def duplicate_customer_groups(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
    max_groups: int = Query(50, ge=1, le=200),
    max_group_size: int = Query(6, ge=2, le=20),
):
    """Likely duplicate customers grouped for the merge UI.

    Matching is by normalized phone, phone tail or exact normalized name;
    every group carries the reason so the user reviews before merging.
    """
    all_groups, scan_truncated = _cached_duplicate_groups(db)
    shown = all_groups[:max_groups]

    wanted_ids = [
        customer_id
        for _key, _reason, ids in shown
        for customer_id in ids[:max_group_size]
    ]
    by_id = (
        {
            c.customer_id: c
            for c in db.query(Customer)
            .filter(Customer.customer_id.in_(wanted_ids))
            .all()
        }
        if wanted_ids
        else {}
    )

    groups = []
    for key, match_reason, ids in shown:
        members = [by_id[cid] for cid in ids[:max_group_size] if cid in by_id]
        if len(members) < 2:
            continue
        groups.append({
            "key": key,
            "match_reason": match_reason,
            "phone": members[0].phone or "",
            "truncated": len(ids) > max_group_size,
            "customers": [
                {
                    "customer_id": c.customer_id,
                    "first_name": c.first_name,
                    "last_name": c.last_name,
                    "phone": c.phone,
                    "second_phone": c.second_phone,
                    "email": c.email,
                    "notes": c.notes,
                    "visits_count": int(c.visits_count or 0),
                    "lifetime_spend": float(c.lifetime_spend or 0),
                    "loyalty_points": float(c.loyalty_points or 0),
                    "current_tier": c.current_tier,
                    "created_at": c.created_at,
                }
                for c in members
            ],
        })

    return {
        "groups": groups,
        # Additive field: consumers that only know `truncated` keep working,
        # while the dialog can say "showing X of Y" instead of hiding groups
        # behind an unshown cap.
        "total_groups": len(all_groups),
        "truncated": scan_truncated or len(all_groups) > max_groups,
    }
