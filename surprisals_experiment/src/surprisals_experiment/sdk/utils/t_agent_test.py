"""T's OpenRouter requests go only to its configured provider, with no fallback."""

import json

from botbox.agents.HomeFiles import HomeFiles

from surprisals_experiment.sdk.utils.t_agent import TAgent


def test_openrouter_routing_pins_route():
    agent = TAgent('openrouter', 'openai/gpt-oss-120b', route='coreweave/fp4', api_key='key', instructions='', on_delta=None)
    home = HomeFiles()
    agent.stage_auth(home)
    content, _ = home.files['.pi/agent/models.json']
    openrouter = json.loads(content)['providers']['openrouter']
    assert openrouter['compat'] == {'openRouterRouting': {'only': ['coreweave/fp4'], 'allow_fallbacks': False}}
    assert openrouter['baseUrl'].endswith('/api/v1')


def test_t_can_read_and_write_but_not_run_bash():
    agent = TAgent('openrouter', 'm', route='r', api_key='key', instructions='', on_delta=None)
    assert ' --tools read,write ' in agent.command() + ' '


def test_native_idle_timeout_and_pi_retries_are_staged():
    agent = TAgent('openrouter', 'm', route='r', api_key='key', instructions='', on_delta=None)
    home = HomeFiles()
    agent.stage_auth(home)
    content, _ = home.files['.pi/agent/settings.json']
    settings = json.loads(content)
    assert settings['httpIdleTimeoutMs'] == 300_000
    assert settings['retry']['maxRetries'] == 60
    assert settings['retry']['baseDelayMs'] == 5000
    assert settings['retry']['maxAgentDelayMs'] == 60000


def test_data_event_timeout_extension_is_staged():
    agent = TAgent("openrouter", "m", route="r", api_key="key", instructions="", on_delta=None)
    home = HomeFiles()
    agent.stage_auth(home)
    content, _ = home.files[".pi/agent/extensions/provider-idle.js"]
    assert b"streamWithDataTimeout" in content
    assert b"idleMs = 300_000" in content
