from tests.helpers import auth_headers, make_user


def _walk_keys(value):
    if isinstance(value, dict):
        for key, child in value.items():
            yield key
            yield from _walk_keys(child)
    elif isinstance(value, list):
        for child in value:
            yield from _walk_keys(child)


def test_current_shift_requires_auth(client):
    resp = client.get("/api/v1/pos-shifts/current")
    assert resp.status_code in (401, 403)


def test_shift_reads_never_expose_password_material(client, db_session):
    """Shift endpoints return ORM rows with the operator joined.

    Without a response model FastAPI serialises the User row's whole
    __dict__, including hashed_password. This pins the safe projection.
    """
    user = make_user(db_session)
    headers = auth_headers(client)

    opened = client.post(
        "/api/v1/pos-shifts/open", json={"opening_cash": 100}, headers=headers
    )
    assert opened.status_code == 200, opened.text

    current = client.get("/api/v1/pos-shifts/current", headers=headers)
    listed = client.get("/api/v1/pos-shifts", headers=headers)
    assert current.status_code == 200, current.text
    assert listed.status_code == 200, listed.text

    for response in (opened, current, listed):
        leaked = [
            key for key in _walk_keys(response.json()) if "password" in key.lower()
        ]
        assert leaked == [], f"{response.request.url} leaked {leaked}"

    # The operator identity the till actually needs is still there.
    assert current.json()["user"]["username"] == user.username


def test_current_shift_none_open(client, db_session):
    make_user(db_session)
    resp = client.get("/api/v1/pos-shifts/current", headers=auth_headers(client))
    assert resp.status_code == 200, resp.text
    assert resp.json() is None


def test_list_shifts_empty(client, db_session):
    make_user(db_session)
    resp = client.get("/api/v1/pos-shifts", headers=auth_headers(client))
    assert resp.status_code == 200, resp.text
    assert resp.json() == []


def test_total_balance_no_shifts(client, db_session):
    make_user(db_session)
    resp = client.get("/api/v1/pos-shifts/total-balance", headers=auth_headers(client))
    assert resp.status_code == 200, resp.text
