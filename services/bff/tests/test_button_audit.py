def test_tax_report_rejects_non_integer_year_without_creating_an_export(client, headers):
    for year in (2025.5, "2025", True, 1969, 2101):
        response = client.post("/api/v1/tax-exports", headers=headers, json={"year": year})
        assert response.status_code == 422, (year, response.json)
    assert client.get("/api/v1/tax-exports", headers=headers).json["data"] == []
    valid = client.post("/api/v1/tax-exports", headers=headers, json={"year": 2025})
    assert valid.status_code == 201
    assert valid.json["data"]["year"] == 2025
