"""Appointment domain services.

The router at `app/api/v1/endpoints/appointments.py` grew to 2000 lines with
serialization, slot rules and invoice helpers living beside 20 routes. Pure,
reusable pieces move here first, so the router can shrink without changing a
single endpoint contract.
"""
