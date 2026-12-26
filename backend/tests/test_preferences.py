"""Personal preferences: closed vocabularies for language and theme.

`system` is a stored theme choice the client resolves against the OS, so it
must round-trip unchanged; anything outside light/dark/system (or ar/en) is a
client bug and must 422 instead of being stored and normalised away later.
"""

from tests.helpers import auth_headers, make_user


def _cashier(client, db_session, username="pref_user", password="Cashier123"):
    make_user(db_session, username=username, password=password, role="cashier")
    return auth_headers(client, username, password)


def test_system_theme_round_trips(client, db_session):
    headers = _cashier(client, db_session)

    resp = client.put(
        "/api/v1/preferences", json={"theme": "system"}, headers=headers
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["theme"] == "system"

    read_resp = client.get("/api/v1/preferences", headers=headers)
    assert read_resp.status_code == 200, read_resp.text
    assert read_resp.json()["theme"] == "system"


def test_unknown_theme_and_language_are_rejected(client, db_session):
    headers = _cashier(client, db_session)

    resp = client.put(
        "/api/v1/preferences", json={"theme": "sepia"}, headers=headers
    )
    assert resp.status_code == 422, resp.text

    resp = client.put(
        "/api/v1/preferences", json={"language": "fr"}, headers=headers
    )
    assert resp.status_code == 422, resp.text


def test_unknown_preference_fields_are_rejected(client, db_session):
    headers = _cashier(client, db_session)

    resp = client.put(
        "/api/v1/preferences",
        json={"theme": "light", "surprise": True},
        headers=headers,
    )
    assert resp.status_code == 422, resp.text
