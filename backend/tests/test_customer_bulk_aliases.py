from app.models.customer import Customer
from tests.helpers import auth_headers, make_user

LEGACY_PATHS = {
    ("POST", "/api/v1/customers/bulk-archive"),
    ("POST", "/api/v1/customers/archive/bulk-restore"),
    ("DELETE", "/api/v1/customers/archive/bulk-permanent"),
}
CANONICAL_PATHS = {
    ("POST", "/api/v1/customers/bulk/archive"),
    ("POST", "/api/v1/customers/bulk/restore"),
    ("DELETE", "/api/v1/customers/bulk/permanent"),
}


def _route_set(client):
    routes = set()
    schema = client.app.openapi()
    for path, operations in schema.get("paths", {}).items():
        for method in operations:
            routes.add((method.upper(), path))
    return routes


def test_bulk_route_aliases_are_registered_without_removing_legacy(client):
    routes = _route_set(client)
    assert CANONICAL_PATHS <= routes
    assert LEGACY_PATHS <= routes


def test_canonical_bulk_archive_restore_permanent_flow(client, db_session):
    make_user(db_session, username="owner1", role="owner")
    customer = Customer(first_name="Bulk", last_name="Customer", phone="01000000071")
    db_session.add(customer)
    db_session.commit()
    customer_id = customer.customer_id
    headers = auth_headers(client, username="owner1")

    archived = client.post(
        "/api/v1/customers/bulk/archive",
        json={"ids": [customer_id], "reason": "اختبار التوحيد"},
        headers=headers,
    )
    assert archived.status_code == 200, archived.text
    assert archived.json()["archived_ids"] == [customer_id]

    restored = client.post(
        "/api/v1/customers/bulk/restore",
        json={"customer_ids": [customer_id]},
        headers=headers,
    )
    assert restored.status_code == 200, restored.text
    assert restored.json()[0]["customer_id"] == customer_id

    archived_again = client.post(
        "/api/v1/customers/bulk/archive",
        json={"customer_ids": [customer_id], "reason": "اختبار التوحيد 2"},
        headers=headers,
    )
    assert archived_again.status_code == 200
    deleted = client.request(
        "DELETE",
        "/api/v1/customers/bulk/permanent",
        json={"customer_ids": [customer_id]},
        headers=headers,
    )
    assert deleted.status_code in (200, 204, 207), deleted.text
    assert db_session.query(Customer).filter(Customer.customer_id == customer_id).first() is None
