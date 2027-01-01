"""CBX-001 regression: the SQLite same-key race loser must return the winner.

The cashbox endpoint calls ``create_cash_transaction(..., commit=False)`` and
catches only ``ValueError``. On SQLite (the ``else`` branch of
``supports_row_lock(db)`` in app/crud/core_business.py) the pre-fix code did a
plain flush with no catch: when a second request with the same
(created_by_user_id, idempotency_key) committed between the loser's early
replay check and its flush, the loser's INSERT hit the unique index and the
``IntegrityError`` propagated past the endpoint -> HTTP 500 for a money
movement that was actually booked by the winner.

The fix wraps vault-balance + row insert + daily aggregate in a layered
savepoint (an outer manual ``SAVEPOINT cbx_idem_outer`` pins the transaction
open against pysqlite's premature-COMMIT-on-RELEASE quirk, an inner
``begin_nested()`` is the rollback unit) and answers ``IntegrityError`` with
the winner's row.

These tests reproduce that window deterministically — no threads, no sleeps:
a ``before_flush`` listener on the Session class injects and commits the
winner the instant the loser's session is about to flush its first
CashTransaction carrying the test key. At that moment the loser holds no
write lock (pysqlite starts no transaction for SELECT/SAVEPOINT, and the ORM
writes are still pending), so the winner's commit cannot deadlock; and the
winner commits strictly AFTER the loser's early replay check (which ran
before this flush) and strictly BEFORE the loser's flush — the exact
CBX-001 window. The listener asserts the key was still unused at fire time,
so the test can never pass via the trivial sequential early-replay path.
"""

import uuid
from decimal import Decimal

from sqlalchemy import event
from sqlalchemy.orm import Session

from conftest import TestingSessionLocal
from app.crud.core_business import create_cash_transaction
from app.models.activity_log import ActivityLog
from app.models.cash_transaction import CashTransaction
from app.models.cashbox_account import CashboxAccount
from tests.helpers import auth_headers, make_user

RACE_AMOUNT = Decimal("75.00")
SEED_AMOUNT = Decimal("100.00")


def _vault_balance(db_session, method="cash"):
    account = (
        db_session.query(CashboxAccount)
        .filter(CashboxAccount.payment_method == method)
        .first()
    )
    return Decimal(str(account.balance)) if account else Decimal("0")


def _winner_listener(key, user_id):
    """Build a one-shot before_flush listener that injects the race winner.

    The listener fires when (and only when) some session is about to flush a
    NEW CashTransaction carrying ``key`` — i.e. the loser's flush inside the
    savepoint branch. It then, synchronously and before any loser SQL is
    emitted, commits the winner's row with the same (user_id, key) from a
    second session.

    Detachment: the ``fired`` flag makes every later firing a no-op (the
    winner's own session flushes through this same hook). The listener must
    NOT call event.remove() from inside itself — SQLAlchemy iterates the
    listener deque while dispatching and raises "deque mutated during
    iteration"; the test's finally block removes it once no dispatch is
    active.

    ``state`` records what happened so the test can prove the flush-time
    race (not the early-replay path) was exercised.
    """
    state = {
        "fired": False,            # listener reached the loser's flush
        "saw_no_prior_row": False, # key was unused when the winner committed
        "winner_id": None,
    }

    def listener(session, flush_context, instances):
        if state["fired"]:
            return
        pending = [
            obj
            for obj in session.new
            if isinstance(obj, CashTransaction)
            and obj.idempotency_key == key
        ]
        if not pending:
            return

        state["fired"] = True

        winner = TestingSessionLocal()
        try:
            # Timing proof: the key must still be unused at this instant.
            # The loser's early replay check ran before this flush and found
            # nothing; the winner now commits inside the race window, and the
            # loser's flush (still to come) will trip the unique index.
            prior = (
                winner.query(CashTransaction)
                .filter(CashTransaction.idempotency_key == key)
                .count()
            )
            state["saw_no_prior_row"] = prior == 0

            row = CashTransaction(
                transaction_no=f"CASH-RACE-{uuid.uuid4().hex[:10].upper()}",
                type="manual_deposit",
                direction="in",
                amount=RACE_AMOUNT,
                # A real winner stamps the vault balance it wrote; this
                # fixture's winner inserts only the ledger row and never
                # touches the vault (that is what makes "vault moved once"
                # decidable below). balance_after is nullable.
                balance_after=None,
                payment_method="cash",
                created_by_user_id=user_id,
                user_id=user_id,
                idempotency_key=key,
            )
            winner.add(row)
            winner.commit()
            state["winner_id"] = row.id
        finally:
            winner.close()

    return listener, state


def _deposit(client, headers, amount):
    return client.post(
        "/api/v1/cashbox/transactions",
        json={"direction": "in", "amount": amount, "payment_method": "cash"},
        headers=headers,
    )


# ------------------------------------------------------------- endpoint path

def test_same_key_race_loser_gets_winner_row_not_500(client, db_session):
    user = make_user(db_session, username="racecash", role="cashier")
    headers = auth_headers(client, username="racecash")

    # Seed with ONE ordinary deposit (no key) so the vault account exists and
    # the trace stays clean: the only legitimate vault movement is this 100.
    seed = _deposit(client, headers, float(SEED_AMOUNT))
    assert seed.status_code == 200, seed.text

    key = f"cbx-race-endpoint-{uuid.uuid4().hex}"
    listener, state = _winner_listener(key, user.id)
    event.listen(Session, "before_flush", listener)
    try:
        # The losing submit: same user, same key, same amount as a
        # double-clicked retry. The winner is injected at flush time.
        resp = client.post(
            "/api/v1/cashbox/transactions",
            json={
                "direction": "in",
                "amount": float(RACE_AMOUNT),
                "payment_method": "cash",
                "idempotency_key": key,
            },
            headers=headers,
        )
    finally:
        try:
            event.remove(Session, "before_flush", listener)
        except Exception:  # noqa: BLE001
            pass

    # The race window was actually exercised — this is the whole point.
    assert state["fired"], (
        "listener never fired: the flush-time race was NOT exercised "
        "(test would be vacuous)"
    )
    assert state["saw_no_prior_row"], (
        "winner found a committed row at flush time — the early replay path "
        "would have caught it; race window missed"
    )
    assert state["winner_id"] is not None

    # CBX-001: pre-fix this was a 500 (IntegrityError past the endpoint's
    # ValueError-only catch). The loser must answer with the winner's row.
    assert resp.status_code == 200, resp.text
    assert resp.json()["id"] == state["winner_id"]

    # Exactly one movement for the key — the winner's.
    rows = (
        db_session.query(CashTransaction)
        .filter(CashTransaction.idempotency_key == key)
        .all()
    )
    assert len(rows) == 1
    assert rows[0].id == state["winner_id"]

    # The vault moved exactly once: the seeding deposit only. The loser's
    # phantom vault write (100 + 75) was rolled back to its savepoint, and
    # the directly-inserted winner never touched the vault.
    db_session.expire_all()
    assert _vault_balance(db_session) == SEED_AMOUNT

    # No audit trail for money that did not move: the loser returned on the
    # replay path before create_audit_log, so only the seed left a row.
    audit = (
        db_session.query(ActivityLog)
        .filter(ActivityLog.action == "CASH_TRANSACTION_CREATED")
        .all()
    )
    assert len(audit) == 1


# ----------------------------------------------------------------- CRUD path

def test_crud_flush_time_race_returns_winner_and_keeps_caller_work(db_session):
    """Companion at the CRUD layer: same hook, commit=False caller.

    Mirrors how expenses/ledger.py calls create_cash_transaction — it flushes
    its own row first, then hands the session over with commit=False. The
    savepoint rollback must undo ONLY the loser's vault+insert+aggregate;
    the caller's prior work has to survive, and the returned row must be the
    winner's, flagged as a replay.
    """
    user = make_user(db_session, username="racerud", role="cashier")

    # Vault exists with a known balance before the call; the fixture's
    # winner never touches it, so it must still read SEED_AMOUNT after.
    db_session.add(CashboxAccount(payment_method="cash", balance=SEED_AMOUNT))
    db_session.commit()

    # Caller prior-work (the ledger.py pattern): the caller flushes its own
    # row BEFORE handing the session to create_cash_transaction. Committed
    # first because SQLite is single-writer: an UNCOMMITTED caller write
    # would hold the database write lock and block the winner's commit
    # ("database is locked" — verified by probe against this venv). That
    # SQLITE_BUSY world is what tests/test_pos_concurrency_sqlite.py covers
    # with real threads + bounded retries; this deterministic reproduction
    # needs the caller's prior work durable before the race window opens.
    prior_work = ActivityLog(
        action="CALLER_PRIOR_WORK",
        entity_type="test",
        description="must survive the loser's savepoint rollback",
    )
    db_session.add(prior_work)
    db_session.flush()
    db_session.commit()

    key = f"cbx-race-crud-{uuid.uuid4().hex}"
    listener, state = _winner_listener(key, user.id)
    event.listen(Session, "before_flush", listener)
    try:
        returned = create_cash_transaction(
            db_session,
            direction="in",
            amount=RACE_AMOUNT,
            transaction_type="manual_deposit",
            payment_method="cash",
            user_id=user.id,
            commit=False,
            idempotency_key=key,
        )
    finally:
        try:
            event.remove(Session, "before_flush", listener)
        except Exception:  # noqa: BLE001
            pass

    assert state["fired"], "listener never fired: race was NOT exercised"
    assert state["saw_no_prior_row"], "early-replay path caught it; race missed"

    # The loser answers with the winner's row, flagged as a replay.
    assert returned is not None
    assert returned.id == state["winner_id"]
    assert getattr(returned, "_idempotent_replay", False) is True

    # One row for the key: the winner's.
    rows = (
        db_session.query(CashTransaction)
        .filter(CashTransaction.idempotency_key == key)
        .all()
    )
    assert len(rows) == 1
    assert rows[0].id == state["winner_id"]

    # Caller prior-work integrity: the rollback undid the loser's phantom
    # vault movement and insert ONLY — the row the caller flushed before the
    # call is still here.
    assert (
        db_session.query(ActivityLog)
        .filter(ActivityLog.action == "CALLER_PRIOR_WORK")
        .count()
        == 1
    )

    # The vault never saw the loser's phantom 100 + 75 write.
    db_session.expire_all()
    assert _vault_balance(db_session) == SEED_AMOUNT

    # Clean the still-open outer-savepoint transaction for teardown.
    db_session.rollback()