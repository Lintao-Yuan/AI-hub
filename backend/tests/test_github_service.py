from unittest.mock import AsyncMock, patch

import pytest

from app.services.github_service import GitHubService


@pytest.mark.asyncio
async def test_get_third_party_skill():
    service = GitHubService()
    mock_response = AsyncMock()
    mock_response.status_code = 200
    mock_response.text = "# My Skill\n\nThis is a skill."

    with patch.object(service._http, "get", return_value=mock_response) as mock_get:
        content = await service.get_third_party_skill("owner", "repo")

    assert content == "# My Skill\n\nThis is a skill."


@pytest.mark.asyncio
async def test_get_third_party_skill_not_found():
    service = GitHubService()
    mock_response = AsyncMock()
    mock_response.status_code = 404

    with patch.object(service._http, "get", return_value=mock_response) as mock_get:
        content = await service.get_third_party_skill("owner", "repo")

    assert content is None
