"""Replaced catalog/profile images are deleted at the update transition.

The upload endpoints only store a file and return its URL; the old file
becomes unreferenced when the owning row's image field changes. These tests
pin that cleanup for employees, barbers, offers, services and products —
including the shared-image case, where a file still referenced by another
row must survive.
"""

from decimal import Decimal

from app.models.employee import Employee
from app.models.offer import Offer
from app.models.product import Product
from app.models.service import Service
from app.utils.media import get_upload_path
from tests.helpers import auth_headers, make_user


def _manager(client, db_session, username="mgr_cleanup"):
    make_user(db_session, username=username, password="Manager123", role="manager")
    return auth_headers(client, username, "Manager123")


def _touch(folder: str, name: str) -> str:
    path = get_upload_path(folder) / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"fake-image-bytes")
    return f"/uploads/{folder}/{name}"


def _path(url: str):
    return get_upload_path("profiles").parent / url.removeprefix("/uploads/")


def test_employee_update_deletes_replaced_photo(client, db_session):
    headers = _manager(client, db_session)
    old_url = _touch("profiles", "emp-old.jpg")
    new_url = _touch("profiles", "emp-new.jpg")
    employee = Employee(
        full_name="Emp Cleanup",
        phone_primary="01077770001",
        job_title="barber",
        profile_image_url=old_url,
    )
    db_session.add(employee)
    db_session.commit()

    resp = client.put(
        f"/api/v1/employees/{employee.id}",
        json={"profile_image_url": new_url},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert not _path(old_url).exists()
    assert _path(new_url).is_file()


def test_barber_put_deletes_replaced_photo(client, db_session):
    headers = _manager(client, db_session, "mgr_barber_put")
    old_url = _touch("profiles", "barber-old.jpg")
    new_url = _touch("profiles", "barber-new.jpg")
    employee = Employee(
        full_name="Barber Put",
        phone_primary="01077770002",
        job_title="barber",
        profile_image_url=old_url,
    )
    db_session.add(employee)
    db_session.commit()

    resp = client.put(
        f"/api/v1/barbers/{employee.id}",
        json={"avatar_url": new_url},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert not _path(old_url).exists()
    assert _path(new_url).is_file()


def test_offer_update_deletes_replaced_image(client, db_session):
    headers = _manager(client, db_session, "mgr_offer_put")
    old_url = _touch("offers", "offer-old.jpg")
    new_url = _touch("offers", "offer-new.jpg")
    offer = Offer(
        name="Cleanup Offer",
        offer_price=Decimal("50"),
        image_url=old_url,
    )
    db_session.add(offer)
    db_session.commit()

    resp = client.put(
        f"/api/v1/offers/{offer.id}",
        json={
            "name": "Cleanup Offer",
            "offer_price": 50,
            "image_url": new_url,
            "version": offer.version,
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert not _path(old_url).exists()
    assert _path(new_url).is_file()


def test_service_update_keeps_shared_image(client, db_session):
    headers = _manager(client, db_session, "mgr_service_put")
    shared_url = _touch("business", "shared-service.jpg")
    new_url = _touch("business", "service-new.jpg")
    first = Service(
        name="Svc One",
        price=Decimal("100"),
        duration_minutes=30,
        image_url=shared_url,
    )
    second = Service(
        name="Svc Two",
        price=Decimal("100"),
        duration_minutes=30,
        image_url=shared_url,
    )
    db_session.add_all([first, second])
    db_session.commit()

    resp = client.put(
        f"/api/v1/services/{first.id}",
        json={
            "name": "Svc One",
            "price": 100,
            "duration_minutes": 30,
            "image_url": new_url,
            "version": first.version,
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    # Still referenced by the second service: must survive.
    assert _path(shared_url).is_file()
    assert _path(new_url).is_file()


def test_service_update_deletes_unshared_old_image(client, db_session):
    headers = _manager(client, db_session, "mgr_service_put2")
    old_url = _touch("business", "service-old.jpg")
    new_url = _touch("business", "service-new2.jpg")
    service = Service(
        name="Svc Solo",
        price=Decimal("80"),
        duration_minutes=45,
        image_url=old_url,
    )
    db_session.add(service)
    db_session.commit()

    resp = client.put(
        f"/api/v1/services/{service.id}",
        json={
            "name": "Svc Solo",
            "price": 80,
            "duration_minutes": 45,
            "image_url": new_url,
            "version": service.version,
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert not _path(old_url).exists()


def test_product_put_and_patch_image_delete_replaced(client, db_session):
    make_user(
        db_session, username="owner_prod", password="Owner123", role="owner"
    )
    headers = auth_headers(client, "owner_prod", "Owner123")

    old_url = _touch("products", "prod-old.jpg")
    mid_url = _touch("products", "prod-mid.jpg")
    new_url = _touch("products", "prod-new.jpg")
    product = Product(
        name="Prod Cleanup",
        sku="SKU-CLEANUP-1",
        unit="piece",
        cost_price=Decimal("10"),
        image_url=old_url,
    )
    db_session.add(product)
    db_session.commit()

    resp = client.put(
        f"/api/v1/products/{product.id}",
        json={
            "name": "Prod Cleanup",
            "unit": "piece",
            "cost_price": 10,
            "image_url": mid_url,
            "version": product.version,
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert not _path(old_url).exists()

    resp = client.patch(
        f"/api/v1/products/{product.id}/update-image",
        params={"image_url": new_url},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert not _path(mid_url).exists()
    assert _path(new_url).is_file()
