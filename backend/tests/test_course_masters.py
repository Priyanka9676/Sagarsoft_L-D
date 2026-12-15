"""The master lists of grades and bands: the rows and columns of the chart."""
from __future__ import annotations

import pytest


@pytest.mark.parametrize("kind", ["grades", "bands"])
def test_a_value_is_added_once_renamed_and_switched_off(api, world, kind):
    client = api(world.admin_id)
    url = f"/lms/course-masters/{kind}"
    made = client.post(url, json={"name": "  L  1 "})
    assert made.status_code == 201 and made.json()["name"] == "L 1"
    assert client.post(url, json={"name": "l 1"}).status_code == 409
    assert client.post(url, json={"name": "a;b"}).status_code == 422
    changed = client.patch(f"{url}/{made.json()['id']}", json={"name": "L2", "status": "Inactive"}).json()
    assert (changed["name"], changed["status"]) == ("L2", "Inactive")
    assert [r["name"] for r in client.get(url).json()] == ["L2"]
    assert client.patch(f"{url}/999", json={"name": "x"}).status_code == 404
